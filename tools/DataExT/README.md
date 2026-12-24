# Scan & Extract — enhanced

A browser-based OCR tool for extracting information from photos and screenshots.

## Supported detection modes
- **Automatic:** estimates whether the image is a table, receipt/invoice, form, or general text.
- **Table:** groups OCR words into visual rows and separates cells using horizontal spacing.
- **Receipt / invoice:** attempts to identify dates, totals, taxes, payment fields and item lines.
- **Form / document fields:** extracts `label: value` pairs and preserves other lines as unlabelled text.
- **Text / screenshot:** returns each recognized line with its OCR confidence.

## Image-condition handling
The app checks approximate contrast and edge detail, generates original/contrast/sharpened/threshold variants, and compares OCR results. It also tests 0°, 90°, 180° and 270° orientations when multi-pass comparison is enabled.

## Use
1. Open `index.html` in a modern browser.
2. Upload or drag in a JPG, PNG, WEBP or BMP image (maximum 15 MB).
3. Keep **Automatic detection** selected or choose a document type manually.
4. Start extraction. Review the editable result and accuracy notes.
5. Export to Excel or copy the table.

## Important limitations
- OCR is probabilistic. Low-quality, skewed, curved, shadowed, handwritten, overlapping or very small text can be misread.
- Automatic classification is heuristic, not a trained document-understanding model.
- Table columns are inferred from word spacing. Tables with merged cells, ruled lines, complex multi-line cells or perspective distortion may need manual correction.
- Receipt parsing is pattern-based. Merchant-specific layouts and currencies may need review.
- This version does not perform perspective correction, handwriting recognition, semantic validation of identifiers, or guaranteed cell-level confidence.
- Processing occurs in the browser. Tesseract.js and SheetJS are loaded from CDNs, so internet access is needed unless those libraries are hosted locally.
