package me.chetqn.printdrop.storage;

import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;

import me.chetqn.printdrop.config.PrintDropProperties;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.stereotype.Component;

@Component
public final class VirusScanner {
    private final PrintDropProperties.Scan config;

    public VirusScanner(PrintDropProperties properties) {
        this.config = properties.scan();
    }

    public void scan(byte[] bytes) {
        if (!config.enabled()) return;
        try (var socket = new Socket()) {
            socket.connect(new InetSocketAddress(config.host(), config.port()), 2000);
            socket.setSoTimeout(10000);
            var out = new DataOutputStream(socket.getOutputStream());
            out.writeBytes("zINSTREAM\0");
            for (int i = 0; i < bytes.length; i += 65536) {
                int length = Math.min(65536, bytes.length - i);
                out.writeInt(length);
                out.write(bytes, i, length);
            }
            out.writeInt(0);
            out.flush();

            var input = socket.getInputStream();
            var reply = new StringBuilder();
            // clamd terminates the reply with NUL and may leave the socket open.
            while (reply.length() < 512) {
                int ch = input.read();
                if (ch == 0) {
                    if ("stream: OK".contentEquals(reply)) return;
                    if (reply.toString().endsWith(" FOUND")) {
                        throw ApiException.invalid("The security scan rejected a document. Choose another file.");
                    }
                    break;
                }
                if (ch == -1) break;
                reply.append((char) ch);
            }
            throw ApiException.unavailable();
        } catch (IOException ex) {
            throw ApiException.unavailable();
        }
    }
}
