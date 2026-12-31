package me.chetqn.printdrop.office;

import java.io.*;
import java.util.HashSet;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import javax.xml.stream.XMLInputFactory;
import javax.xml.stream.XMLStreamConstants;
import javax.xml.stream.XMLStreamException;
import me.chetqn.printdrop.exception.ApiException;

/** Only forward checked parts of a macro-free OOXML package. No extraction to the filesystem. */
final class OfficePackage {
    private static final int MAX_EXPANDED = 100 * 1024 * 1024;
    private static final int MAX_PARTS = 4096;
    private static final int MAX_PREPARED = 22 * 1024 * 1024;
    private static final int MAX_MANIFEST = 1024 * 1024;

    private OfficePackage() {}

    static byte[] prepare(byte[] source, String format, boolean fitColumns) {
        String main = switch (format) {
            case "docx" -> "word/document.xml";
            case "xlsx" -> "xl/workbook.xml";
            case "pptx" -> "ppt/presentation.xml";
            default -> throw ApiException.invalid("Choose a DOCX, XLSX or PPTX file.");
        };
        if (fitColumns && !format.equals("xlsx")) {
            throw ApiException.invalid("Fit columns is available for Excel workbooks only.");
        }
        if (source.length >= 2 && source[0] == (byte) 0xd0 && source[1] == (byte) 0xcf) {
            throw ApiException.invalid("Save an unlocked DOCX, XLSX or PPTX copy without a password.");
        }
        var names = new HashSet<String>();
        var copy = new LimitedOutput(source.length);
        var xml = xmlFactory();
        boolean manifest = false, worksheet = false;
        try (var input = new Parts(source); var output = new ZipOutputStream(copy)) {
            for (ZipEntry part; (part = input.getNextEntry()) != null; ) {
                var name = part.getName();
                if (name.isEmpty() || name.length() > 512 || name.startsWith("/") || name.contains("\\")
                        || name.contains("../") || !names.add(name)) {
                    throw unreadable();
                }
                if (names.size() > MAX_PARTS) throw tooComplex();
                if (name.toLowerCase(Locale.ROOT).endsWith("/vbaproject.bin")) throw macros();
                if (part.isDirectory()) continue;
                output.putNextEntry(new ZipEntry(name));
                if (name.equals("[Content_Types].xml")) {
                    byte[] data = input.readNBytes(MAX_MANIFEST + 1);
                    if (data.length > MAX_MANIFEST) throw tooComplex();
                    checkTypes(xml, data, main, format);
                    manifest = true;
                    output.write(data);
                } else if (fitColumns && name.matches("xl/worksheets/[^/]+\\.xml")) {
                    ExcelPrintLayout.fit(xml, input, output);
                    worksheet = true;
                } else {
                    input.transferTo(output);
                }
                output.closeEntry();
            }
        } catch (IOException | XMLStreamException | IllegalArgumentException e) {
            throw unreadable();
        }
        if (!manifest || !names.contains("_rels/.rels") || !names.contains(main) || (fitColumns && !worksheet)) {
            throw unreadable();
        }
        return copy.toByteArray();
    }

    private static XMLInputFactory xmlFactory() {
        var xml = XMLInputFactory.newDefaultFactory();
        xml.setProperty(XMLInputFactory.SUPPORT_DTD, false);
        xml.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES, false);
        return xml;
    }

    private static void checkTypes(XMLInputFactory xml, byte[] data, String main, String format)
            throws XMLStreamException {
        String expected = "application/vnd.openxmlformats-officedocument." + switch (format) {
            case "docx" -> "wordprocessingml.document";
            case "xlsx" -> "spreadsheetml.sheet";
            default -> "presentationml.presentation";
        } + ".main+xml";
        var reader = xml.createXMLStreamReader(new ByteArrayInputStream(data));
        boolean found = false;
        try {
            while (reader.hasNext()) {
                int event = reader.next();
                if (event == XMLStreamConstants.DTD) throw unreadable();
                if (event != XMLStreamConstants.START_ELEMENT) continue;
                var type = reader.getAttributeValue(null, "ContentType");
                if (type == null) continue;
                String lower = type.toLowerCase(Locale.ROOT);
                if (lower.contains("macroenabled") || lower.contains("vbaproject") || lower.contains("macrosheet")) {
                    throw macros();
                }
                if (("/" + main).equals(reader.getAttributeValue(null, "PartName"))) {
                    if (found || !expected.equals(type)) throw unreadable();
                    found = true;
                }
            }
        } finally {
            reader.close();
        }
        if (!found) throw unreadable();
    }

    // Count actual expanded bytes, including skipped entries and XML read by the streaming parser.
    private static final class Parts extends ZipInputStream {
        private int remaining = MAX_EXPANDED;

        Parts(byte[] data) { super(new ByteArrayInputStream(data)); }

        @Override public int read(byte[] bytes, int off, int len) throws IOException {
            int n = super.read(bytes, off, len);
            if (n > 0 && (remaining -= n) < 0) throw tooComplex();
            return n;
        }
    }

    private static final class LimitedOutput extends ByteArrayOutputStream {
        LimitedOutput(int size) { super(size); }
        @Override public void write(int b) {
            if (count >= MAX_PREPARED) throw tooComplex();
            super.write(b);
        }
        @Override public void write(byte[] bytes, int off, int len) {
            if (len > MAX_PREPARED - count) throw tooComplex();
            super.write(bytes, off, len);
        }
    }

    static ApiException unreadable() {
        return ApiException.invalid("This file doesn't match its Office format. Save a fresh DOCX, XLSX or PPTX copy.");
    }

    private static ApiException macros() {
        return ApiException.invalid("Save a copy without macros before converting.");
    }

    private static ApiException tooComplex() {
        return new ApiException(413, "This Office file is too large or complex. Split it into smaller files.");
    }
}
