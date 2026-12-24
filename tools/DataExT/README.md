# Scan & Extract

A static, browser-based image-to-spreadsheet prototype for GitHub Pages.

## Files
- `index.html` — page structure and CDN library references
- `styles.css` — responsive interface
- `app.js` — image handling, OCR row grouping, editable results and Excel export

## Publish with GitHub Pages (no software installation)
1. Open your GitHub repository in a browser.
2. Select **Add file → Create new file**.
3. Name the file `index.html`, paste the full contents of `index.html` from this package, and commit.
4. Repeat for `styles.css` and `app.js` in the same repository folder.
5. Open **Settings → Pages**.
6. Under **Build and deployment**, choose **Deploy from a branch**.
7. Select branch `main` and folder `/ (root)`, then save.
8. Wait for GitHub Pages to publish. Open the URL shown on the Pages settings screen.

If you want the tool in a folder such as `tools/scan-and-extract/`, create all three files inside that folder. The published URL will end with `/tools/scan-and-extract/`.

## How to use
1. Open the published page.
2. Upload a clear JPG, PNG, WEBP or BMP image (up to 15 MB).
3. Enter the output column names in order, separated by commas. For example: `X, Y, Z`.
4. Choose whether the first detected row is a header.
5. Start extraction and wait for OCR to finish.
6. Review and edit the cells in the result table.
7. Download the `.xlsx` file.

## Important limitations
- This is client-side OCR, not a trained table-understanding model. It groups recognized words into visual text rows and estimates column breaks from horizontal gaps.
- Complex merged cells, multi-line cells, rotated/curved photos, faint grid lines, handwriting, low resolution, skew, and dense tables may be misread or aligned incorrectly.
- The requested column names currently define the output headers and expected column count; they do **not** semantically identify arbitrary source columns. The app does not yet understand instructions such as “find the column labelled X and extract it” when source columns are in a different order. Review and correct the extracted table.
- OCR confidence is a word-recognition estimate, not a verified percentage of correct cells or values.
- Excel export uses the SheetJS browser library. OCR uses Tesseract.js. Both are loaded from public CDNs, so the first load and OCR require an internet connection.
- Images are processed in the browser. The app does not upload them to a server, but the browser downloads the OCR library and English language data from the CDN.
- For confidential company data, check your organization's policies before using any browser-based third-party library.

## Next improvements
For reliable extraction of real-world tables, add explicit table-grid detection, header-to-column mapping, per-cell bounding-box overlays, multi-page processing, and a review step that lets users map detected source columns to requested output fields.
