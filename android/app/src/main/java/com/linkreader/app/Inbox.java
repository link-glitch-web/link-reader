package com.linkreader.app;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.Dns;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import static java.nio.charset.StandardCharsets.UTF_8;

@CapacitorPlugin(name="Inbox")
public class Inbox extends Plugin {
    private static final int MAX = 52428800;
    // Keep source lookups off the file-transfer and cancellation queue.
    private final ExecutorService lookups = Executors.newFixedThreadPool(12);
    private final ExecutorService tasks = Executors.newFixedThreadPool(4);
    private volatile ServerSocket server;
    private final Map<String,File> pending = new java.util.concurrent.ConcurrentHashMap<>();

    private JSObject stage(InputStream in, int length, String name, int limit) throws IOException {
        return stage(in,length,name,limit,null);
    }
    private JSObject stage(InputStream in,int length,String name,int limit,String id) throws IOException {
        if (length > limit || length == 0) throw new IOException();
        File file = File.createTempFile("link-in-", ".tmp", getContext().getCacheDir());
        int written = 0;
        try (FileOutputStream out = new FileOutputStream(file)) {
            byte[] buffer = new byte[65536];
            while (length < 0 || written < length) {
                int n = in.read(buffer,0,length < 0 ? buffer.length : Math.min(buffer.length,length-written));
                if (n < 0) break;
                written += n;
                if(id!=null) {
                    if(!downloads.containsKey(id)) throw new IOException();
                    JSObject data = new JSObject();
                    data.put("id",id);
                    data.put("done",written);
                    data.put("total",length);
                    notifyListeners("progress",data);
                }
                if (written > limit) throw new IOException();
                out.write(buffer,0,n);
            }
            if (written == 0 || (length >= 0 && written != length)) throw new IOException();
            out.getFD().sync();
        } catch (IOException ex) { file.delete(); throw ex; }
        String key = UUID.randomUUID().toString();
        pending.put(key,file);
        JSObject obj = new JSObject();
        obj.put("key",key);
        obj.put("name",name);
        obj.put("uri",Uri.fromFile(file).toString());
        return obj;
    }
    @PluginMethod public void release(PluginCall call) {
        File file = pending.remove(call.getString("key",""));
        if (file != null) file.delete();
        call.resolve();
    }
    private void receive(InputStream in, int length, String name) throws IOException {
        if (!name.matches("(?i)[^/\\\\\\r\\n]{1,180}\\.(txt|pdf|epub|mobi|azw3|fb2|cbz)") || pending.size() >= 8)
            throw new IOException();
        notifyListeners("incoming",stage(in,length,name,MAX),true);
    }
    @Override protected void handleOnNewIntent(Intent intent) {
        Uri uri = Intent.ACTION_SEND.equals(intent.getAction()) ? intent.getParcelableExtra(Intent.EXTRA_STREAM) :
            Intent.ACTION_VIEW.equals(intent.getAction()) ? intent.getData() : null;
        if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority() == null ||
            uri.getAuthority().startsWith(getContext().getPackageName())) return;
        tasks.execute(() -> {
            try (Cursor cursor = getContext().getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null);
                 InputStream in = getContext().getContentResolver().openInputStream(uri)) {
                if (cursor == null || !cursor.moveToFirst() || in == null) throw new IOException();
                receive(in,-1,cursor.getString(0));
            } catch (Exception e) { notifyListeners("failed",new JSObject(),true); }
        });
    }

    private final Map<String,Call> downloads = new java.util.concurrent.ConcurrentHashMap<>();
    @PluginMethod public void cancelDownload(PluginCall call) {
        Call conn=downloads.remove(call.getString("id",""));
        if(conn!=null) tasks.execute(conn::cancel);
        call.resolve();
    }
    private static boolean isRedirect(int status) {
        return status==301 || status==302 || status==303 || status==307 || status==308;
    }
    private static void validateUrl(URL url, boolean lan) throws IOException {
        if (url.getUserInfo()!=null) throw new IOException();
        if(lan) {
            if(!url.getProtocol().matches("https?") || !url.getHost().matches("localhost|[0-9.]+")) throw new IOException();
        } else if(!"https".equals(url.getProtocol()) || (url.getPort()!=-1 && url.getPort()!=443)) throw new IOException();
        for (InetAddress ip : InetAddress.getAllByName(url.getHost())) {
            if(lan) {
                if(!ip.isLoopbackAddress() && !ip.isSiteLocalAddress()) throw new IOException();
            } else if (ip.isAnyLocalAddress() || ip.isLoopbackAddress() || ip.isLinkLocalAddress() || ip.isSiteLocalAddress() || ip.isMulticastAddress()) throw new IOException();
        }
    }
    private static final String UA = "LinkReaderOSS/5.0";
    private static final MediaType FORM = MediaType.parse("application/x-www-form-urlencoded");
    private static final OkHttpClient SYSTEM_CLIENT = makeClient(Dns.SYSTEM);
    private static OkHttpClient makeClient(Dns dns) {
        return new OkHttpClient.Builder().dns(dns)
            .followRedirects(false).followSslRedirects(false)
            .connectTimeout(5, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS).build();
    }
    private static class HttpStatusException extends IOException {
        final int status;
        HttpStatusException(int status) { super("HTTP " + status); this.status = status; }
    }
    private Response execute(URL url, String method, String body, boolean lan, OkHttpClient client, String id) throws IOException {
        for (int hops = 0; ; hops++) {
            validateUrl(url, lan);
            Request.Builder builder = new Request.Builder().url(url)
                .header("User-Agent", UA).header("Cookie", "").header("Accept-Encoding", "identity");
            if ("POST".equals(method)) builder.post(RequestBody.create(FORM, body == null ? "" : body));
            else builder.get();
            Call call = client.newCall(builder.build());
            downloads.put(id, call);
            Response response = call.execute();
            int status = response.code();
            if (isRedirect(status)) {
                String location = response.header("Location");
                if (location != null && hops < 3) {
                    URL next;
                    try { next = new URL(url, location); }
                    catch (MalformedURLException e) { response.close(); throw new IOException(); }
                    boolean switchToGet = status == 303 || ((status == 301 || status == 302) && "POST".equals(method));
                    response.close();
                    if (switchToGet) { method = "GET"; body = null; }
                    url = next;
                    continue;
                }
                response.close();
                throw new HttpStatusException(status);
            }
            if (status == 200) return response;
            response.close();
            throw new HttpStatusException(status);
        }
    }
    @PluginMethod public void download(PluginCall call) {
        boolean small=call.getBoolean("small",false);
        (small ? lookups : tasks).execute(() -> {
            String id=call.getString("id","");
            boolean lan=call.getBoolean("lan",false);
            String method=String.valueOf(call.getString("method","GET")).toUpperCase(Locale.ROOT);
            String body=call.getString("body","");
            if (!"GET".equals(method) && !"POST".equals(method)) { call.reject("请求方式无效"); return; }
            try {
                URL url = new URL(call.getString("url"));
                List<OkHttpClient> clients = new ArrayList<>();
                clients.add(SYSTEM_CLIENT);
                IOException last = null;
                for (OkHttpClient client : clients) {
                    Response response = null;
                    try {
                        response = execute(url, method, body, lan, client, id);
                        ResponseBody rb = response.body();
                        if (rb == null) throw new IOException();
                        int limit = small ? 2097152 : MAX;
                        try (InputStream in = rb.byteStream()) {
                            call.resolve(stage(in, (int) Math.min(Integer.MAX_VALUE, rb.contentLength()), "download", limit, small ? null : id));
                        }
                        return;
                    } catch (HttpStatusException e) { call.reject("HTTP " + e.status); return; }
                    catch (UnknownHostException e) { last = e; }
                    catch (SocketTimeoutException e) { last = e; }
                    catch (IOException e) { last = e; }
                    finally { if (response != null) response.close(); }
                }
                if (last instanceof SocketTimeoutException) call.reject("连接或读取超时");
                else if (last instanceof UnknownHostException) call.reject("书源域名解析失败");
                else call.reject("来源未响应或文件超过限制");
            } catch (Exception e) { call.reject("来源未响应或文件超过限制"); }
            finally { downloads.remove(id); }
        });
    }

    private static final String PAGE = "<meta charset=utf-8><meta name=viewport content='width=device-width'><title>Link 阅读</title>"
        + "<body style='background:#f7f5f0;color:#1b5e4b;font:18px system-ui;text-align:center;padding:12vh 4vw'>"
        + "<h1>Link 阅读</h1><div style='border:2px dashed;padding:10vh 2em;border-radius:20px'>拖入书籍，或选择文件 · 每本不超过 50 MiB<p><input type=file multiple></p></div><pre></pre>"
        + "<script>async function send(files){for(const f of files){let ok=false;try{ok=f.size<=52428800&&(await fetch(location.pathname,{method:'POST',headers:{'X-Book':encodeURIComponent(f.name)},body:f})).ok}catch{}document.querySelector('pre').textContent+=f.name+(ok?' 已发送，请在手机确认':' 发送失败')+'\\n'}}"
        + "document.querySelector('input').onchange=e=>send(e.target.files);ondragover=e=>e.preventDefault();ondrop=e=>{e.preventDefault();send(e.dataTransfer.files)}</script>";
    private void handle(Socket socket, String path) {
        try (Socket client = socket) {
            client.setSoTimeout(15000);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();
            int status = 400;
            String body = "";
            try {
                StringBuilder headers = new StringBuilder();
                while (headers.length()<8192) {
                    int c=in.read();
                    if (c<0) return;
                    headers.append((char)c);
                    if (c==10 && headers.length()>=4 && headers.substring(headers.length()-4).equals("\r\n\r\n")) break;
                }
                String[] lines = headers.toString().split("\r\n");
                if (lines[0].equals("GET "+path+" HTTP/1.1")) { body=PAGE; status=200; }
                else if (lines[0].equals("POST "+path+" HTTP/1.1")) {
                    int length = 0;
                    String name="";
                    for (String line:lines) {
                        String[] pair=line.split(":",2);
                        if ("Content-Length".equalsIgnoreCase(pair[0])) length=Integer.parseInt(pair[1].trim());
                        if ("X-Book".equalsIgnoreCase(pair[0])) name=URLDecoder.decode(pair[1].trim(),"UTF-8");
                    }
                    if (length<=0) throw new IOException();
                    receive(in,length,name);
                    status=200;
                }
            } catch (Exception ignored) {}
            out.write(("HTTP/1.1 "+status+" Result\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n"+body).getBytes(UTF_8));
        } catch (IOException ignored) {}
    }
    @PluginMethod public synchronized void start(PluginCall call) {
        closeServer();
        try {
            InetAddress host = null;
            for (NetworkInterface network : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!network.getName().matches("(wlan|ap|swlan).*")) continue;
                for (InetAddress ip : Collections.list(network.getInetAddresses()))
                    if (ip instanceof Inet4Address && ip.isSiteLocalAddress()) host=ip;
            }
            if (host==null) throw new IOException();
            ServerSocket listening = new ServerSocket(0,4,host);
            server=listening;
            String path="/"+UUID.randomUUID();
            JSObject result=new JSObject();
            result.put("url","http://"+host.getHostAddress()+":"+listening.getLocalPort()+path);
            tasks.execute(() -> {
                try (ServerSocket resource = listening) {
                    long until = android.os.SystemClock.elapsedRealtime()+600000;
                    while (android.os.SystemClock.elapsedRealtime()<until) {
                        resource.setSoTimeout((int)Math.max(1,until-android.os.SystemClock.elapsedRealtime()));
                        handle(resource.accept(),path);
                    }
                } catch (IOException ignored) {}
            });
            call.resolve(result);
        } catch (IOException e) { call.reject("请先连接 Wi-Fi 或开启热点"); }
    }
    private synchronized void closeServer() {
        if (server!=null) try { server.close(); } catch(IOException ignored) {}
        server=null;
    }
    @PluginMethod public void stop(PluginCall call) { closeServer(); call.resolve(); }
    @Override protected void handleOnDestroy() { closeServer(); lookups.shutdownNow(); tasks.shutdownNow(); }
}
