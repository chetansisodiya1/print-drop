package me.chetqn.printdrop.storage;

import java.util.List;
import java.util.concurrent.Semaphore;

import me.chetqn.printdrop.entity.OrderFile.Stored;
import me.chetqn.printdrop.exception.ApiException;
import org.springframework.stereotype.Service;

@Service
public final class DocumentVerifier {
    private final DocumentStore store;
    private final VirusScanner scanner;
    private final Semaphore slots = new Semaphore(2);

    public DocumentVerifier(DocumentStore store, VirusScanner scanner) {
        this.store = store;
        this.scanner = scanner;
    }

    public void verify(List<Stored> files) {
        // Bound memory independently of HTTP thread count. Process only one file per slot at a time.
        if (!slots.tryAcquire()) throw ApiException.limited();
        try {
            for (Stored file : files) verifyOne(file);
        } finally {
            slots.release();
        }
    }

    private void verifyOne(Stored stored) {
        byte[] bytes = store.read(stored);
        scanner.scan(bytes);
        DocumentInspector.verify(stored.file(), bytes);
    }
}
