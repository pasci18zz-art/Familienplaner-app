package de.familie.planer;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;

/**
 * Spracherkennung mit dem Android-SpeechRecognizer (Deutsch).
 * Sendet an die App: "state" (ready/speaking/processing), "level" (Lautstärke),
 * "partial" (Zwischentext), "final" (bis zu 5 Vorschläge), "error".
 */
@CapacitorPlugin(
    name = "Sprache",
    permissions = { @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }) }
)
public class SprachePlugin extends Plugin {

    private SpeechRecognizer recognizer;
    private final Handler main = new Handler(Looper.getMainLooper());

    @PluginMethod
    public void available(PluginCall call) {
        JSObject r = new JSObject();
        r.put("available", SpeechRecognizer.isRecognitionAvailable(getContext()));
        r.put("permission", getPermissionState("microphone") == PermissionState.GRANTED);
        call.resolve(r);
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "afterPermission");
            return;
        }
        begin(call);
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            begin(call);
        } else {
            call.reject("Das Mikrofon ist für die App nicht erlaubt.", "PERMISSION");
        }
    }

    private void begin(final PluginCall call) {
        final String lang = call.getString("language", "de-DE");
        main.post(() -> {
            try {
                destroyRecognizer();
                if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                    call.reject("Auf diesem Gerät ist keine Spracherkennung verfügbar.", "UNAVAILABLE");
                    return;
                }
                recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
                recognizer.setRecognitionListener(new Listener());
                Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
                i.putExtra(RecognizerIntent.EXTRA_ONLY_RETURN_LANGUAGE_PREFERENCE, false);
                i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
                i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
                i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1800L);
                i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L);
                i.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 1500L);
                recognizer.startListening(i);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Start fehlgeschlagen", "START");
            }
        });
    }

    @PluginMethod
    public void stop(final PluginCall call) {
        main.post(() -> {
            if (recognizer != null) recognizer.stopListening();
            call.resolve();
        });
    }

    @PluginMethod
    public void cancel(final PluginCall call) {
        main.post(() -> {
            destroyRecognizer();
            call.resolve();
        });
    }

    private void destroyRecognizer() {
        if (recognizer != null) {
            try {
                recognizer.cancel();
                recognizer.destroy();
            } catch (Exception ignored) {
            }
            recognizer = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        destroyRecognizer();
    }

    @Override
    protected void handleOnPause() {
        destroyRecognizer();
    }

    private void emitState(String status) {
        JSObject o = new JSObject();
        o.put("status", status);
        notifyListeners("state", o);
    }

    private void emitMatches(String event, Bundle b) {
        ArrayList<String> m = b != null ? b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) : null;
        JSArray arr = new JSArray();
        if (m != null) for (String s : m) arr.put(s);
        JSObject o = new JSObject();
        o.put("matches", arr);
        notifyListeners(event, o);
    }

    private class Listener implements RecognitionListener {
        @Override public void onReadyForSpeech(Bundle params) { emitState("ready"); }
        @Override public void onBeginningOfSpeech() { emitState("speaking"); }
        @Override public void onRmsChanged(float rmsdB) {
            JSObject o = new JSObject();
            o.put("rms", rmsdB);
            notifyListeners("level", o);
        }
        @Override public void onBufferReceived(byte[] buffer) { }
        @Override public void onEndOfSpeech() { emitState("processing"); }
        @Override public void onError(int error) {
            JSObject o = new JSObject();
            o.put("code", error);
            notifyListeners("error", o);
            main.post(SprachePlugin.this::destroyRecognizer);
        }
        @Override public void onResults(Bundle results) {
            emitMatches("final", results);
            main.post(SprachePlugin.this::destroyRecognizer);
        }
        @Override public void onPartialResults(Bundle partialResults) { emitMatches("partial", partialResults); }
        @Override public void onEvent(int eventType, Bundle params) { }
    }
}
