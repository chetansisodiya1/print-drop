package me.chetqn.printdrop.exception;

import jakarta.servlet.http.HttpServletRequest;

import me.chetqn.printdrop.dto.Responses;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

@RestControllerAdvice
public class ApiExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(ApiExceptionHandler.class);

    @ExceptionHandler(ApiException.class)
    ResponseEntity<Responses.Error> api(ApiException error) {
        return error(error.status(), error.getMessage());
    }

    @ExceptionHandler({MethodArgumentNotValidException.class, HttpMessageNotReadableException.class})
    ResponseEntity<Responses.Error> invalid(HttpServletRequest request) {
        if (request.getServletPath().startsWith("/api/admin/")) {
            return error(400, "Check the required fields and the format of each ID or code.");
        }
        return error(400, "Check the required fields, file details and print options.");
    }

    @ExceptionHandler(DuplicateKeyException.class)
    ResponseEntity<Responses.Error> conflict() {
        return error(409, "That shop link or account is already in use.");
    }

    @ExceptionHandler(TransientDataAccessException.class)
    ResponseEntity<Responses.Error> busy() {
        return error(503, "The service is busy. Please retry.");
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<Responses.Error> unexpected(Exception ex) {
        if (ex instanceof ErrorResponse e && e.getStatusCode().is4xxClientError()) {
            return error(e.getStatusCode().value(), "Invalid request.");
        }
        // JDBC and storage exceptions can contain credentials, file names or signed URLs.
        log.error("Request failed ({})", ex.getClass().getSimpleName());
        return error(500, "PrintDrop could not complete your request. Please try again.");
    }

    private ResponseEntity<Responses.Error> error(int status, String message) {
        return ResponseEntity.status(status).body(new Responses.Error(message));
    }
}
