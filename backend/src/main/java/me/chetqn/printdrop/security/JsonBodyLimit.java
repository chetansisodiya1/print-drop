package me.chetqn.printdrop.security;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.lang.reflect.Type;

import me.chetqn.printdrop.exception.ApiException;
import org.springframework.core.MethodParameter;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpInputMessage;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.RequestBodyAdviceAdapter;

@ControllerAdvice
public final class JsonBodyLimit extends RequestBodyAdviceAdapter {
    static final int LIMIT = 32 * 1024;

    @Override
    public boolean supports(MethodParameter parameter, Type type, Class<? extends HttpMessageConverter<?>> converter) {
        return true;
    }

    @Override
    public HttpInputMessage beforeBodyRead(HttpInputMessage request, MethodParameter parameter, Type type,
                                           Class<? extends HttpMessageConverter<?>> converter) throws IOException {
        // RequestGuard bounds fixed-length bodies. Bound chunked JSON before parsing, too.
        if (request.getHeaders().getContentLength() >= 0) return request;
        byte[] body = request.getBody().readNBytes(LIMIT + 1);
        if (body.length > LIMIT) throw ApiException.large();
        return new HttpInputMessage() {
            public HttpHeaders getHeaders() { return request.getHeaders(); }
            public InputStream getBody() { return new ByteArrayInputStream(body); }
        };
    }
}
