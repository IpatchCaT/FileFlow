# Scan & Extract — table extraction improvements

Browser-based OCR tool for extracting tables, receipts, forms and text from images.

## Improvements in this build

- Table-oriented OCR configuration when table mode is selected or a column schema is supplied. The OCR pass prioritises digits, decimal points, signs and X/Y/Z headers.
- OCR pass scoring considers numerical-token ratio and row coverage in addition to OCR confidence. This reduces selection of high-confidence but structurally irrelevant text.
- Table reconstruction uses OCR word bounding-box geometry. Word centres are clustered into column positions, then words are grouped by visual row and assigned to the nearest column. This replaces the previous large-horizontal-gap heuristic that merged or misplaced cells.
- X/Y/Z numeric cells that contain non-numeric text are highlighted for review instead of being silently accepted as valid numbers.
- CSV and JSON export have been added alongside Excel and clipboard export.
- Existing upload, image enhancement, rotation trials, editable output and manual review remain available.

## Use

1. Open `index.html` in a modern browser.
2. Upload a JPG, PNG, WEBP or BMP image (maximum 15 MB).
3. For coordinate or numeric tables, leave the column schema as `X, Y, Z` or enter the correct column names.
4. Choose **Table / spreadsheet** for a known table. Automatic mode also enables numeric-table OCR when a column schema is supplied.
5. Start extraction and verify highlighted cells against the original image before exporting.

## Important limitations

- This is a client-side Tesseract.js implementation. It does not yet use OpenCV.js, PaddleOCR, a trained table-structure model, or perspective rectification.
- Column clustering is based on OCR word bounding boxes. It is more reliable than splitting by arbitrary whitespace, but tables with merged cells, irregular columns, heavy perspective distortion or severe blur may still require correction.
- OCR confidence is not a calibrated probability of correctness. Highlighting detects suspicious formatting, not every incorrect digit.
- The supplied reference screenshot is only 177 pixels wide. Upscaling cannot recover detail absent from the source. Higher-resolution originals are expected to produce better results.
- No claim of 100% accuracy is made. Review extracted values before using them in engineering, mapping or other precision-sensitive work.
- Tesseract.js and SheetJS are loaded from CDNs, so internet access is required unless the libraries are hosted locally.
