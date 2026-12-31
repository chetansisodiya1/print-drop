package me.chetqn.printdrop.storage;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Arrays;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.exception.ApiException;
import org.apache.pdfbox.io.RandomAccessReadBuffer;
import org.apache.pdfbox.pdfparser.PDFParser;

public final class DocumentInspector {
    private static final long MAX_PIXELS = 64_000_000;
    private static final byte[] PNG_END = {0, 0, 0, 0, 73, 69, 78, 68, -82, 66, 96, -126};

    private DocumentInspector() {}

    static void verify(OrderFile file, byte[] bytes) {
        try {
            if (file.pdf()) {
                verifyPdf(bytes, file.pageCount());
            } else {
                verifyImage(bytes, file.contentType().equals("image/png"));
            }
        } catch (ApiException ex) {
            throw ex;
        } catch (IOException | RuntimeException ex) {
            throw ApiException.invalid("This document could not be verified. Choose a readable PDF, JPG or PNG.");
        }
    }

    public static void verifyConvertedPdf(byte[] bytes) {
        try {
            verifyPdf(bytes, null);
        } catch (ApiException ex) {
            throw ex;
        } catch (IOException | RuntimeException ex) {
            throw new ApiException(502, "The converter returned an unreadable PDF. Try again.");
        }
    }

    private static void verifyPdf(byte[] bytes, Integer expected) throws IOException {
        try (var input = new RandomAccessReadBuffer(bytes);
             var pdf = new PDFParser(input).parse(false)) {
            if (pdf.isEncrypted() || !pdf.getCurrentAccessPermission().canPrint()) {
                throw ApiException.invalid("Choose an unlocked PDF that allows printing.");
            }
            // Check the actual page tree as well as the declared Count.
            int pages = pdf.getNumberOfPages();
            if (expected == null && pages > 500) {
                throw new ApiException(413, "The PDF exceeds 500 pages. Split the document before converting.");
            }
            if (pages < 1 || (expected != null && pages != expected)) throw wrongPages();
            int count = 0;
            for (var page : pdf.getPages()) {
                if (++count > pages) throw wrongPages();
                var box = page.getCropBox();
                if (!(box.getWidth() > 0 && box.getHeight() > 0 && Float.isFinite(box.getWidth() + box.getHeight()))) {
                    throw ApiException.invalid("One of the PDF pages has no printable area.");
                }
            }
            if (count != pages) throw wrongPages();
        }
    }

    private static ApiException wrongPages() {
        return ApiException.invalid("The PDF page count changed. Choose the file again.");
    }

    private static void verifyImage(byte[] bytes, boolean png) throws IOException {
        int end = bytes.length;
        if (end < PNG_END.length || (png
                ? !Arrays.equals(bytes, end - PNG_END.length, end, PNG_END, 0, PNG_END.length)
                : bytes[end - 2] != (byte) 0xff || bytes[end - 1] != (byte) 0xd9)) {
            throw ApiException.invalid("This image is incomplete. Choose the original photo.");
        }
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw ApiException.invalid("Choose a JPG or PNG image.");
            var reader = readers.next();
            try {
                if (!reader.getFormatName().equalsIgnoreCase(png ? "png" : "jpeg")) {
                    throw ApiException.invalid("The image type does not match its contents.");
                }
                reader.setInput(input, true, true);
                int w = reader.getWidth(0);
                int h = reader.getHeight(0);
                if (w < 1 || h < 1 || (long) w * h > MAX_PIXELS || Math.max(w, h) > 32768) {
                    throw ApiException.invalid("Choose a smaller image, up to 64 megapixels.");
                }
                // Decode the compressed image into a small buffer without writing any file to disk.
                int step = Math.max(1, Math.max(w, h) / 1024);
                var params = reader.getDefaultReadParam();
                params.setSourceSubsampling(step, step, 0, 0);
                reader.read(0, params).flush();
            } finally {
                reader.dispose();
            }
        }
    }
}
