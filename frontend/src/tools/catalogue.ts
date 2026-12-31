import { FileText, Images, Printer, FolderOpen, Calculator } from 'lucide-react'
export const groups = {
  PDF: [FileText, 'rose'],
  Photos: [Images, 'ice'],
  Print: [Printer, 'mint'],
  Files: [FolderOpen, 'lilac'],
  Counter: [Calculator, 'lemon'],
} as const
export type Group = keyof typeof groups
const pdf = 'application/pdf'
const photos = 'image/jpeg,image/png,image/webp,image/avif,image/bmp,image/gif,.heic,.heif'
type Entry = { title: string; hint: string; group: Group; accept: string; multiple: boolean }
export const catalogue: Record<string, Entry> = {}
function add(group: Group, accept: string, rows: Record<string, [string, string, boolean?]>) {
  for (const [id, [title, hint, multiple = false]] of Object.entries(rows))
    catalogue[id] = { group, accept, title, hint, multiple }
}
add('PDF', pdf, {
  merge: ['Merge PDF', 'Combine PDFs in the order you choose.', true],
  split: ['Split PDF', 'Save separate pages or groups of pages in a ZIP.'],
  organize: ['Organize PDF', 'Reorder, repeat or omit pages using a page list.'],
  extract: ['Extract Pages', 'Keep selected pages in a new PDF.'],
  remove: ['Remove Pages', 'Drop unwanted pages from a copy.'],
  rotate: ['Rotate PDF', 'Turn all pages or just a selection.'],
  reverse: ['Reverse PDF', 'Put the last page first.'],
  mix: ['Alternate & Mix', 'Interleave two sets of scanned pages.', true],
  odd: ['Odd or Even Pages', 'Separate front and back pages.'],
  blank: ['Add Blank Pages', 'Insert a blank sheet after selected pages.'],
  gray: ['Grayscale PDF', 'Make an image-based black and white copy.'],
  flatten: ['Flatten PDF', 'Turn filled form fields into fixed page content.'],
  resizePdf: ['Resize PDF Pages', 'Fit pages to a new paper size.'],
  cropPdf: ['Crop PDF', 'Trim the visible edges. Hidden content is still in the file.'],
  jpg: ['PDF to JPG', 'Export pages as JPEG images.'],
  png: ['PDF to PNG', 'Export pages as lossless images.'],
  long: ['PDF to Long Image', 'Stack pages into one tall PNG.'],
  text: ['PDF to Text', 'Extract selectable text. Use Auto Form Fill for scans.'],
  markdown: ['PDF to Markdown', 'Export selectable text under page headings.'],
  watermark: ['PDF Watermark', 'Stamp a light text label on each page.'],
  number: ['Page Numbers', 'Add a running count at the bottom.'],
  bates: ['Bates Numbering', 'Add a reference prefix and serial number.'],
  header: ['Header & Footer', 'Put a label at the top or bottom of pages.'],
  annotate: ['Add Text to PDF', 'Place a line of text at a chosen position.'],
  sign: ['Sign PDF', 'Place your signature image on a page. This is a visual mark.'],
  fillPdf: ['Fill PDF Form', 'Complete interactive text fields and checkboxes.'],
  metadata: ['Edit PDF Metadata', 'Change title, author and subject.'],
  inspectPdf: ['PDF Inspector', 'See paper sizes, rotations and document properties.'],
  comparePdf: ['Compare PDFs', 'Find pages whose text differs in two PDFs.', true],
})
add('Print', pdf, {
  nup: ['Multiple Pages per Sheet', 'Fit 2, 4 or 6 pages on each printed side.'],
  booklet: ['Booklet Maker', 'Arrange pages for folded, duplex printing.'],
})
add('Print', photos, {
  imagesPdf: ['Images to PDF', 'Arrange photos on separate PDF pages.', true],
  passport: ['Passport Photo Sheet', 'Arrange photos on printable A4 sheets.'],
  idSheet: ['ID Card Sheet', 'Put a card front and back on one A4 page.', true],
  contact: ['Contact Sheet', 'Print a grid of photos together.', true],
})
add('Photos', photos, {
  convert: [
    'Image Converter',
    'Convert JPG, PNG, WebP, HEIC, AVIF, GIF or BMP to JPG, PNG or WebP.',
  ],
  compress: ['Compress Image', 'Reduce a photo to the target KB in JPEG format.'],
  upscale: ['Upscale Image', 'Enlarge an image using smooth interpolation.'],
  crop: ['Crop Image', 'Trim the same percentage from each edge.'],
  flip: ['Rotate & Flip', 'Turn or mirror a photo.'],
  circle: ['Circle Crop', 'Make a round PNG with transparent corners.'],
  rounded: ['Round Corners', 'Soften the corners of an image.'],
  border: ['Border & Padding', 'Add a frame with a colour of your choice.'],
  transparent: ['Remove White Background', 'Make light pixels transparent in a PNG.'],
  ink: ['Signature from Photo', 'Isolate dark handwriting on light paper.'],
  adjust: ['Photo Adjustments', 'Adjust brightness, contrast and saturation.'],
  bw: ['Black & White Threshold', 'Clean a document scan for printing.'],
  grayscale: ['Grayscale Image', 'Remove colour from a photo.'],
  negative: ['Invert Colours', 'Reverse light and dark tones.'],
  pixel: ['Pixelate Image', 'Make a blocky copy of an image.'],
  label: ['Add Text to Image', 'Write a caption on a photo.'],
  mark: ['Image Watermark', 'Overlay a translucent text stamp.'],
  strip: ['Remove Photo Metadata', 'Re-encode pixels without original EXIF or GPS tags.'],
  info: ['Image Info', 'Check dimensions, type, size and print dimensions.'],
  join: ['Merge Images', 'Join photos vertically or horizontally.', true],
  collage: ['Collage Maker', 'Arrange multiple photos in a grid.', true],
  tiles: ['Image Splitter', 'Cut a large image into separate tiles.'],
})
add('Files', '*/*', {
  zip: ['Create ZIP', 'Pack documents into one archive.', true],
  fileInfo: ['File Info', 'Check file names, sizes, types and last changes.', true],
  same: ['Compare Files', 'Check whether two files contain identical bytes.', true],
})
add('Files', '.txt,.md,.csv', {
  combineText: ['Merge Text Files', 'Combine plain text in your chosen order.', true],
  textPdf: ['Text to PDF', 'Prepare a printable copy of a text file.'],
})
add('Files', '.docx,.xlsx,.pptx', {
  officePdf: [
    'Office to PDF',
    'Convert Word, Excel or PowerPoint with images, tables and page layouts.',
  ],
  office: [
    'Office to Printable Text',
    'Make a simple text printout on this device. Images and original formatting are left out.',
  ],
})
add('Counter', '', {
  qr: ['QR Code Generator', 'Make a printable QR for a link or short text.'],
  barcode: ['Barcode Generator', 'Create a Code 128 barcode for a reference number.'],
  dpi: ['DPI & Print Size', 'Convert pixels to print dimensions in mm.'],
  gst: ['GST Calculator', 'Add or separate GST from an amount.'],
  age: ['Age Calculator', 'Check applicant age on a cutoff date.'],
  days: ['Date Difference', 'Count days between two dates.'],
  count: ['Word Counter', 'Check word and character limits.'],
  changeCase: ['Change Case', 'Format names or addresses before copying.'],
})

add('Counter', photos, {
  readQr: ['Read QR from Image', 'Read a saved QR without opening its link.'],
})
