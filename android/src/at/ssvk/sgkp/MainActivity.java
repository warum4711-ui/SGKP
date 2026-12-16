package at.ssvk.sgkp;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.widget.EditText;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.File;
import java.io.FileOutputStream;

public class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> fileCb;
    private static final int REQ_FILE = 11;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setTextZoom(100);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                if (url.startsWith("file:")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception e) {}
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsAlert(WebView v, String url, String msg, final JsResult r) {
                new AlertDialog.Builder(MainActivity.this).setTitle("SGKP").setMessage(msg).setCancelable(false)
                    .setPositiveButton("OK", new DialogInterface.OnClickListener(){ public void onClick(DialogInterface d,int w){ r.confirm(); }}).show();
                return true;
            }
            @Override public boolean onJsConfirm(WebView v, String url, String msg, final JsResult r) {
                new AlertDialog.Builder(MainActivity.this).setTitle("SGKP").setMessage(msg).setCancelable(false)
                    .setPositiveButton("OK", new DialogInterface.OnClickListener(){ public void onClick(DialogInterface d,int w){ r.confirm(); }})
                    .setNegativeButton("Abbrechen", new DialogInterface.OnClickListener(){ public void onClick(DialogInterface d,int w){ r.cancel(); }}).show();
                return true;
            }
            @Override public boolean onJsPrompt(WebView v, String url, String msg, String def, final JsPromptResult r) {
                final EditText in = new EditText(MainActivity.this); in.setText(def == null ? "" : def);
                new AlertDialog.Builder(MainActivity.this).setTitle("SGKP").setMessage(msg).setView(in).setCancelable(false)
                    .setPositiveButton("OK", new DialogInterface.OnClickListener(){ public void onClick(DialogInterface d,int w){ r.confirm(in.getText().toString()); }})
                    .setNegativeButton("Abbrechen", new DialogInterface.OnClickListener(){ public void onClick(DialogInterface d,int w){ r.cancel(); }}).show();
                return true;
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                try { startActivityForResult(Intent.createChooser(i, "Datei wählen"), REQ_FILE); }
                catch (Exception e) { fileCb = null; return false; }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        if (b != null) web.restoreState(b);
        else web.loadUrl("file:///android_asset/index.html");
        if (android.os.Build.VERSION.SDK_INT >= 23 && android.os.Build.VERSION.SDK_INT <= 28
                && checkSelfPermission("android.permission.WRITE_EXTERNAL_STORAGE") != 0) {
            requestPermissions(new String[]{"android.permission.WRITE_EXTERNAL_STORAGE"}, 5);
        }
    }

    @Override protected void onSaveInstanceState(Bundle o) { super.onSaveInstanceState(o); web.saveState(o); }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_FILE && fileCb != null) {
            Uri[] r = null;
            if (res == RESULT_OK && data != null && data.getData() != null) r = new Uri[]{data.getData()};
            fileCb.onReceiveValue(r);
            fileCb = null;
        }
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("(function(){var m=document.getElementById('modalHost');if(m){closeModal();return '1';}return '0';})()",
            new ValueCallback<String>() { public void onReceiveValue(String v) { if (!"\"1\"".equals(v)) moveTaskToBack(true); } });
    }

    @Override protected void onPause() { super.onPause(); web.evaluateJavascript("try{saveDBnow()}catch(e){}", null); }

    class Bridge {
        @JavascriptInterface public void print() {
            runOnUiThread(new Runnable() { public void run() {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                PrintAttributes a = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS).build();
                pm.print("SGKP", web.createPrintDocumentAdapter("SGKP"), a);
            }});
        }
        @JavascriptInterface public String saveFileB64(String name, String b64) {
            try { return saveBytes(name, android.util.Base64.decode(b64, android.util.Base64.DEFAULT)); } catch (Exception e) { return ""; }
        }
        String saveBytes(String name, byte[] data) {
            try {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null || (!dir.exists() && !dir.mkdirs())) dir = getExternalFilesDir(null);
                File f = new File(dir, name);
                FileOutputStream o = new FileOutputStream(f); o.write(data); o.close();
                return f.getAbsolutePath();
            } catch (Exception e) {
                try {
                    File f = new File(getExternalFilesDir(null), name);
                    FileOutputStream o = new FileOutputStream(f); o.write(data); o.close();
                    return f.getAbsolutePath();
                } catch (Exception e2) { return ""; }
            }
        }
        @JavascriptInterface public String saveFile(String name, String text) {
            try {
                File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null || (!dir.exists() && !dir.mkdirs())) dir = getExternalFilesDir(null);
                File f = new File(dir, name);
                FileOutputStream o = new FileOutputStream(f);
                o.write(text.getBytes("UTF-8"));
                o.close();
                return f.getAbsolutePath();
            } catch (Exception e) {
                try {
                    File f = new File(getExternalFilesDir(null), name);
                    FileOutputStream o = new FileOutputStream(f);
                    o.write(text.getBytes("UTF-8"));
                    o.close();
                    return f.getAbsolutePath();
                } catch (Exception e2) { return ""; }
            }
        }
    }
}
