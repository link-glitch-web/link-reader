package com.linkreader.app;

import android.speech.tts.TextToSpeech;
import android.app.*;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.media.MediaMetadata;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name="Narrator")
public class Narrator extends Plugin {
    private TextToSpeech engine;
    private PluginCall pending;
    private PluginCall listing;
    @PluginMethod public synchronized void speakers(PluginCall call) {
        if(engine==null) {
            listing=call;
            engine=new TextToSpeech(getContext(),this::init);
        } else list(call);
    }
    private void list(PluginCall call) {
        JSArray names=new JSArray();
        if(ready) for(Voice v:engine.getVoices()) if(!v.isNetworkConnectionRequired()) names.put(v.getName());
        JSObject data=new JSObject();
        data.put("names",names);
        call.resolve(data);
    }
    private boolean ready;
    private MediaSession session;
    private boolean paused;
    private int sequence;
    private String utterance;
    private static final int NOTICE = 404;
    private synchronized void media(boolean pause) {
        NotificationManager manager = getContext().getSystemService(NotificationManager.class);
        if(session == null) {
            manager.createNotificationChannel(new NotificationChannel("reading","听书",NotificationManager.IMPORTANCE_LOW));
            session = new MediaSession(getContext(),"Link Reader");
            session.setCallback(new MediaSession.Callback(){
                @Override public void onPause(){ suspendVoice(); }
                @Override public void onPlay(){ resumeVoice(); }
                @Override public void onStop(){ stopReading(); }
            },new Handler(Looper.getMainLooper()));
            session.setActive(true);
        }
        String title=pending.getString("title","Link 阅读");
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE,title).build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY|PlaybackState.ACTION_PAUSE|PlaybackState.ACTION_PLAY_PAUSE|PlaybackState.ACTION_STOP)
            .setState(pause?PlaybackState.STATE_PAUSED:PlaybackState.STATE_PLAYING,PlaybackState.PLAYBACK_POSITION_UNKNOWN,pause?0f:1f).build());
        manager.notify(NOTICE,new Notification.Builder(getContext(),"reading")
            .setSmallIcon(android.R.drawable.ic_media_play).setContentTitle(title)
            .setContentText(pause?"已暂停":"正在朗读").setOnlyAlertOnce(true)
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()))
            .setOngoing(!pause).build());
    }
    private synchronized void suspendVoice(){
        if(pending==null || paused)return;
        paused=true;
        utterance=null;
        engine.stop();
        media(true);
    }
    private synchronized void resumeVoice(){
        if(pending==null || !paused)return;
        paused=false;
        read();
    }

    @PluginMethod public synchronized void say(PluginCall call) {
        if(pending!=null) stopReading();
        pending = call;
        if (engine == null) {
            engine = new TextToSpeech(getContext(), this::init);
        } else if (ready) read();
    }

    private synchronized void init(int status) {
        if (engine == null) return;
        if (status == TextToSpeech.SUCCESS && engine.getVoices() != null) {
            for (Voice v : engine.getVoices()) {
                if (!v.isNetworkConnectionRequired() && v.getLocale().getLanguage().equals("zh")
                        && engine.setVoice(v) == TextToSpeech.SUCCESS) {
                    ready = true;
                    break;
                }
            }
        }
        if(listing!=null){list(listing);listing=null;}
        if (!ready) {
            stopReading();
            engine.shutdown();
            engine = null;
            return;
        }
        engine.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            public void onStart(String id) {}
            public void onDone(String id) { finish(id,true); }
            public void onError(String id) { finish(id,false); }
        });
        read();
    }

    private void read() {
        if (pending == null) return;
        String name=pending.getString("name","");
        for(Voice v:engine.getVoices()) if(!v.isNetworkConnectionRequired() &&
                (name.isEmpty()?v.getLocale().getLanguage().equals("zh"):v.getName().equals(name))) {
            engine.setVoice(v);
            break;
        }
        engine.setSpeechRate(pending.getFloat("rate",1f));
        media(false);
        String id = utterance = "speech-"+(++sequence);
        if (engine.speak(pending.getString("text"), TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) finish(id,false);
    }

    private synchronized void finish(String id, boolean ok) {
        if (pending == null || !id.equals(utterance)) return;
        if (ok) pending.resolve(); else pending.reject("朗读停止");
        pending = null;
    }

    private synchronized void stopReading() {
        if (engine != null) engine.stop();
        if (pending != null) pending.reject("朗读停止");
        pending=null;
        paused=false;
        utterance=null;
        if(session!=null){
            session.release();
            session=null;
            getContext().getSystemService(NotificationManager.class).cancel(NOTICE);
        }
    }
    @PluginMethod public void stop(PluginCall call) { stopReading(); call.resolve(); }
    @Override protected synchronized void handleOnDestroy() {
        stopReading();
        if (engine != null) engine.shutdown();
        engine = null;
    }
}
