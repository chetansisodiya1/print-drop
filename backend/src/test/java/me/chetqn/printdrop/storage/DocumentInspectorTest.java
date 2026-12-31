package me.chetqn.printdrop.storage;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.Arrays;

import javax.imageio.ImageIO;
import me.chetqn.printdrop.entity.OrderFile;
import me.chetqn.printdrop.entity.Shop;
import me.chetqn.printdrop.exception.ApiException;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.encryption.AccessPermission;
import org.apache.pdfbox.pdmodel.encryption.StandardProtectionPolicy;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DocumentInspectorTest {
    @ParameterizedTest
    @ValueSource(strings = {"png", "jpeg"})
    void validatesDecodedImageAndRejectsBrokenOrMislabelledBytes(String format) throws Exception {
        var output = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(12, 24, BufferedImage.TYPE_INT_RGB), format, output);
        byte[] bytes = output.toByteArray();
        var file = file("image/" + format, 1);
        assertThatCode(() -> DocumentInspector.verify(file, bytes)).doesNotThrowAnyException();
        assertThatThrownBy(() -> DocumentInspector.verify(file, Arrays.copyOf(bytes, bytes.length - 1)))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> DocumentInspector.verify(file("application/pdf", 1), bytes))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void verifiesRealPdfPagesAndRejectsPasswordProtectedContent() throws Exception {
        var normal = pdf(false);
        assertThatCode(() -> DocumentInspector.verify(file("application/pdf", 2), normal)).doesNotThrowAnyException();
        assertThatThrownBy(() -> DocumentInspector.verify(file("application/pdf", 1), normal))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> DocumentInspector.verify(file("application/pdf", 2), pdf(true)))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> DocumentInspector.verify(file("application/pdf", 1), "%PDF-1.7".getBytes()))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void convertedPdfAccepts500PagesAndRejectsTheNextPage() throws Exception {
        try (var doc = new PDDocument(); var out = new ByteArrayOutputStream()) {
            for (int i = 0; i < 500; i++) doc.addPage(new PDPage());
            doc.save(out);
            DocumentInspector.verifyConvertedPdf(out.toByteArray());
            out.reset();
            doc.addPage(new PDPage());
            doc.save(out);
            assertThatThrownBy(() -> DocumentInspector.verifyConvertedPdf(out.toByteArray()))
                    .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.status()).isEqualTo(413))
                    .hasMessageContaining("500 pages");
        }
    }

    private byte[] pdf(boolean locked) throws Exception {
        try (var doc = new PDDocument(); var out = new ByteArrayOutputStream()) {
            doc.addPage(new PDPage());
            doc.addPage(new PDPage());
            if (locked) doc.protect(new StandardProtectionPolicy("owner", "user", new AccessPermission()));
            doc.save(out);
            return out.toByteArray();
        }
    }

    private OrderFile file(String type, int pages) {
        return new OrderFile("id", "sample", 1, type, pages, 1, "", Shop.Paper.A4,
                OrderFile.Color.BLACK_AND_WHITE, OrderFile.Sides.SINGLE);
    }
}
