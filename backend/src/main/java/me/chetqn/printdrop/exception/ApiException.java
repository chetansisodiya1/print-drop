package me.chetqn.printdrop.exception;

public class ApiException extends RuntimeException {
    private final int status;

    public ApiException(int status, String message) {
        super(message);
        this.status = status;
    }

    public int status() { return status; }

    public static ApiException invalid(String message) { return new ApiException(400, message); }
    public static ApiException forbidden() { return new ApiException(403, "You don’t have access to this shop."); }
    public static ApiException missing() { return new ApiException(404, "This item is unavailable. Check the link."); }
    public static ApiException conflict(String message) { return new ApiException(409, message); }
    public static ApiException expired() { return new ApiException(410, "This link has expired."); }
    public static ApiException large() { return new ApiException(413, "The upload exceeds the allowed size."); }
    public static ApiException limited() { return new ApiException(429, "Too many requests. Please wait and try again."); }
    public static ApiException unavailable() {
        return new ApiException(503, "Document storage is temporarily unavailable. Please try again.");
    }
}
