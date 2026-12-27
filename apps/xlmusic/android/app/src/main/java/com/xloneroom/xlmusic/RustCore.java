package com.xloneroom.xlmusic;

/**
 * JNI-мост в Rust-ядро XLMusic (libxlmusic_core.so).
 *
 * Один стабильный вход: JSON-запрос → JSON-ответ. Если библиотека не
 * загрузилась (например, устройство не поддерживает ABI), интерфейс
 * автоматически переходит на TypeScript-реализацию тех же алгоритмов —
 * приложение остаётся рабочим.
 */
public final class RustCore {

    private static boolean loaded = false;
    private static String loadError = "не инициализировано";

    static {
        try {
            System.loadLibrary("xlmusic_core");
            loaded = true;
            loadError = "";
        } catch (Throwable t) {
            loaded = false;
            loadError = t.getMessage() == null ? t.toString() : t.getMessage();
        }
    }

    private RustCore() {
    }

    private static native String nativeDispatch(String request);

    private static native String nativeVersion();

    public static boolean isLoaded() {
        return loaded;
    }

    public static String loadError() {
        return loadError;
    }

    public static String dispatch(String request) {
        if (!loaded) {
            return "{\"ok\":false,\"error\":\"Ядро Rust недоступно: " + escape(loadError) + "\"}";
        }
        try {
            String response = nativeDispatch(request);
            return response == null ? "{\"ok\":false,\"error\":\"пустой ответ ядра\"}" : response;
        } catch (Throwable t) {
            return "{\"ok\":false,\"error\":\"сбой ядра: " + escape(t.toString()) + "\"}";
        }
    }

    public static String version() {
        if (!loaded) {
            return "unavailable";
        }
        try {
            String value = nativeVersion();
            return value == null ? "unknown" : value;
        } catch (Throwable t) {
            return "error";
        }
    }

    private static String escape(String value) {
        if (value == null) {
            return "";
        }
        return value.replace("\\", "\\\\").replace("\"", "'").replace("\n", " ");
    }
}
