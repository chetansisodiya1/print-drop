package me.chetqn.printdrop.office;

import java.io.FilterInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.*;

import javax.xml.namespace.QName;
import javax.xml.stream.*;
import javax.xml.stream.events.Attribute;
import javax.xml.stream.events.StartElement;

/** Change only the print settings in a copy. Whole-sheet export would also print hidden sheets. */
final class ExcelPrintLayout {
    // In the OOXML worksheet sequence pageSetup follows pageMargins and precedes these elements.
    private static final Set<String> AFTER_SETUP = Set.of("headerFooter", "rowBreaks", "colBreaks",
            "customProperties", "cellWatches", "ignoredErrors", "smartTags", "drawing", "legacyDrawing",
            "legacyDrawingHF", "picture", "oleObjects", "controls", "webPublishItems", "tableParts", "extLst");

    private ExcelPrintLayout() {}

    static void fit(XMLInputFactory xml, InputStream part, OutputStream copy) throws XMLStreamException {
        // XML readers may close their input at EOF. The next ZIP entry still belongs to the caller.
        var reader = xml.createXMLEventReader(new FilterInputStream(part) {
            @Override public void close() {}
        });
        var events = XMLEventFactory.newDefaultFactory();
        var out = XMLOutputFactory.newDefaultFactory().createXMLEventWriter(copy, "UTF-8");
        QName root = null;
        int depth = 0;
        boolean properties = false, inProperties = false, fit = false, setup = false;
        try {
            while (reader.hasNext()) {
                var event = reader.nextEvent();
                if (event.getEventType() == XMLStreamConstants.DTD) throw OfficePackage.unreadable();
                if (event.isStartDocument()) event = events.createStartDocument("UTF-8", "1.0");
                if (event.isStartElement()) {
                    var tag = event.asStartElement();
                    String name = tag.getName().getLocalPart();
                    if (++depth == 1) {
                        root = tag.getName();
                        if (!"worksheet".equals(name)) throw OfficePackage.unreadable();
                    } else if (depth == 2) {
                        if (!properties && !"sheetPr".equals(name)) {
                            var pr = child(root, "sheetPr");
                            out.add(events.createStartElement(pr, null, null));
                            insert(events, out, root, "pageSetUpPr");
                            out.add(events.createEndElement(pr, null));
                            properties = true;
                        }
                        if ("sheetPr".equals(name)) {
                            if (properties) throw OfficePackage.unreadable();
                            inProperties = properties = true;
                        }
                        if ("pageSetup".equals(name)) {
                            if (setup) throw OfficePackage.unreadable();
                            event = adjusted(events, tag);
                            setup = true;
                        } else if (!setup && AFTER_SETUP.contains(name)) {
                            insert(events, out, root, "pageSetup");
                            setup = true;
                        }
                    } else if (depth == 3 && inProperties && "pageSetUpPr".equals(name)) {
                        event = adjusted(events, tag);
                        fit = true;
                    }
                } else if (event.isEndElement()) {
                    if (depth == 2 && inProperties) {
                        if (!fit) insert(events, out, root, "pageSetUpPr");
                        inProperties = false;
                    }
                    if (depth == 1 && !setup) insert(events, out, root, "pageSetup");
                    depth--;
                }
                out.add(event);
            }
            if (root == null || depth != 0 || !properties) throw OfficePackage.unreadable();
            out.flush();
        } finally {
            reader.close();
            out.close();
        }
    }

    private static QName child(QName root, String name) {
        return new QName(root.getNamespaceURI(), name, root.getPrefix());
    }

    private static void insert(XMLEventFactory events, XMLEventWriter out, QName root, String name)
            throws XMLStreamException {
        var tag = child(root, name);
        out.add(adjusted(events, events.createStartElement(tag, null, null)));
        out.add(events.createEndElement(tag, null));
    }

    private static StartElement adjusted(XMLEventFactory events, StartElement tag) {
        var attributes = new ArrayList<Attribute>();
        tag.getAttributes().forEachRemaining(attributes::add);
        if ("pageSetUpPr".equals(tag.getName().getLocalPart())) {
            attributes.removeIf(a -> a.getName().equals(new QName("fitToPage")));
            attributes.add(events.createAttribute("fitToPage", "1"));
        } else {
            attributes.removeIf(a -> Set.of("scale", "fitToWidth", "fitToHeight").contains(a.getName().toString()));
            attributes.add(events.createAttribute("fitToWidth", "1"));
            attributes.add(events.createAttribute("fitToHeight", "0"));
        }
        return events.createStartElement(tag.getName(), attributes.iterator(), tag.getNamespaces());
    }
}
