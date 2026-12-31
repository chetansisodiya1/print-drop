package me.chetqn.printdrop.office;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import me.chetqn.printdrop.exception.ApiException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class OfficePackageTest {
    private static final String SHEET = "xl/worksheets/sheet1.xml";
    private static final String MANIFEST = "[Content_Types].xml";
    private static final Path BOOK = Path.of("src/test/resources/documents/Sales.xlsx");

    @Test
    void normalConversionRetainsPartsAndFitChangesOnlyWorksheetSettings() throws Exception {
        byte[] book = Files.readAllBytes(BOOK);
        var original = parts(book);
        var normal = parts(OfficePackage.prepare(book, "xlsx", false));
        var fit = parts(OfficePackage.prepare(book, "xlsx", true));
        assertThat(normal.keySet()).isEqualTo(original.keySet());
        assertThat(fit.keySet()).isEqualTo(original.keySet());
        original.forEach((name, value) -> {
            assertThat(normal.get(name)).isEqualTo(value);
            if (!name.startsWith("xl/worksheets/")) assertThat(fit.get(name)).isEqualTo(value);
        });
        assertThat(text(fit.get(SHEET))).contains("fitToWidth=\"1\"", "fitToHeight=\"0\"", "fitToPage=\"1\"",
                "orientation=\"portrait\"", "SUM(D202:J202)").doesNotContain("scale=\"100\"");
        assertThat(book).isEqualTo(Files.readAllBytes(BOOK));
    }

    @Test
    void missingSettingsAreInsertedInSchemaOrderWithTheOriginalNamespacePrefix() throws Exception {
        var original = parts(Files.readAllBytes(BOOK));
        original.put(SHEET, """
                <x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
                  <x:sheetData/><x:pageMargins/><x:headerFooter/>
                </x:worksheet>
                """.getBytes(StandardCharsets.UTF_8));
        var sheet = text(parts(OfficePackage.prepare(pack(original), "xlsx", true)).get(SHEET));
        assertThat(sheet).containsSubsequence("<x:sheetPr>", "<x:pageSetUpPr ", "fitToPage=\"1\"",
                "<x:sheetData", "<x:pageMargins", "<x:pageSetup ", "<x:headerFooter");
        assertThat(sheet).containsOnlyOnce("fitToWidth=\"1\"").containsOnlyOnce("fitToHeight=\"0\"");
    }

    @Test
    void macrosAndLockedCopiesGiveUsefulErrors() throws Exception {
        var original = parts(Files.readAllBytes(BOOK));
        original.put("xl/vbaProject.bin", new byte[16]);
        var withMacros = pack(original);
        assertThatThrownBy(() -> OfficePackage.prepare(withMacros, "xlsx", false))
                .isInstanceOf(ApiException.class).hasMessageContaining("without macros");
        assertThatThrownBy(() -> OfficePackage.prepare(new byte[]{(byte) 0xd0, (byte) 0xcf}, "docx", false))
                .isInstanceOf(ApiException.class).hasMessageContaining("password");
    }

    @ParameterizedTest
    @ValueSource(strings = {"[Content_Types].xml", "xl/workbook.xml", "_rels/.rels"})
    void incompletePackagesAreRejected(String missing) throws Exception {
        var original = parts(Files.readAllBytes(BOOK));
        original.remove(missing);
        var invalid = pack(original);
        assertThatThrownBy(() -> OfficePackage.prepare(invalid, "xlsx", false)).isInstanceOf(ApiException.class);
    }

    @Test
    void limitsTheNumberOfPartsAndTheirTotalExpandedSize() throws Exception {
        var entries = parts(Files.readAllBytes(BOOK));
        for (int i = 0; i < 4096; i++) entries.put("xl/media/part" + i, new byte[0]);
        var manyParts = pack(entries);
        assertThatThrownBy(() -> OfficePackage.prepare(manyParts, "xlsx", false))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(413));

        entries = parts(Files.readAllBytes(BOOK));
        byte[] block = new byte[1024 * 1024];
        for (int i = 0; i < 100; i++) entries.put("xl/media/part" + i, block);
        var large = pack(entries);
        assertThatThrownBy(() -> OfficePackage.prepare(large, "xlsx", true))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(413));
    }

    @Test
    void invalidSheetOrManifestCannotProduceAPartialResult() throws Exception {
        for (var name : new String[]{SHEET, MANIFEST}) {
            var original = parts(Files.readAllBytes(BOOK));
            original.put(name, "<broken".getBytes(StandardCharsets.UTF_8));
            byte[] invalid = pack(original);
            assertThatThrownBy(() -> OfficePackage.prepare(invalid, "xlsx", true)).isInstanceOf(ApiException.class);
        }
    }

    private static String text(byte[] data) { return new String(data, StandardCharsets.UTF_8); }

    private static Map<String, byte[]> parts(byte[] data) throws IOException {
        var entries = new LinkedHashMap<String, byte[]>();
        try (var zip = new ZipInputStream(new ByteArrayInputStream(data))) {
            for (ZipEntry e; (e = zip.getNextEntry()) != null; ) entries.put(e.getName(), zip.readAllBytes());
        }
        return entries;
    }

    private static byte[] pack(Map<String, byte[]> entries) throws IOException {
        var bytes = new ByteArrayOutputStream();
        try (var zip = new ZipOutputStream(bytes)) {
            for (var entry : entries.entrySet()) {
                zip.putNextEntry(new ZipEntry(entry.getKey()));
                zip.write(entry.getValue());
                zip.closeEntry();
            }
        }
        return bytes.toByteArray();
    }
}
