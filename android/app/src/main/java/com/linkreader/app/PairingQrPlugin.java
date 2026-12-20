package com.linkreader.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.barcode.BarcodeScanner;
import com.google.mlkit.vision.barcode.BarcodeScannerOptions;
import com.google.mlkit.vision.barcode.BarcodeScanning;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.common.InputImage;

@CapacitorPlugin(name = "PairingQr")
public class PairingQrPlugin extends Plugin {
    @PluginMethod
    public void scan(PluginCall call) {
        String encoded = call.getString("image");
        if (encoded == null || encoded.isEmpty() || encoded.length() > 24 * 1024 * 1024) {
            call.reject("照片过大或无效，请重新拍照");
            return;
        }

        final Bitmap bitmap;
        try {
            byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw new IllegalArgumentException();
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inSampleSize = 1;
            while (Math.max(bounds.outWidth, bounds.outHeight) / options.inSampleSize > 2400) {
                options.inSampleSize *= 2;
            }
            bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
            if (bitmap == null) throw new IllegalArgumentException();
        } catch (Exception error) {
            call.reject("无法读取照片，请重新拍照或从相册选择照片");
            return;
        }

        BarcodeScannerOptions options = new BarcodeScannerOptions.Builder()
                .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
                .build();
        BarcodeScanner scanner = BarcodeScanning.getClient(options);
        scanner.process(InputImage.fromBitmap(bitmap, 0))
                .addOnSuccessListener(barcodes -> {
                    String value = null;
                    for (Barcode barcode : barcodes) {
                        String candidate = barcode.getRawValue();
                        if (candidate != null && candidate.startsWith("linkreader://pair?")) {
                            value = candidate;
                            break;
                        }
                    }
                    JSObject result = new JSObject();
                    result.put("value", value);
                    call.resolve(result);
                })
                .addOnFailureListener(error -> call.reject("二维码识别失败，请重新拍照"))
                .addOnCompleteListener(task -> {
                    scanner.close();
                    bitmap.recycle();
                });
    }
}
