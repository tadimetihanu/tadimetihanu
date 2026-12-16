import io
import os
import zipfile
import xml.etree.ElementTree as ET
from typing import Dict, Any, List

PLAIN_TEXT_EXTENSIONS = {
    ".txt", ".md", ".csv", ".tsv", ".json", ".log", ".yaml", ".yml", ".xml", ".html", ".htm"
}
SUPPORTED_EXTENSIONS = PLAIN_TEXT_EXTENSIONS | {".pdf", ".docx"}


def _decode_text_bytes(content: bytes) -> str:
    """Decode text bytes using UTF-8 (with BOM handling) and Latin-1 fallback."""
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return content.decode(encoding)
        except UnicodeDecodeError:
            continue
    return content.decode("utf-8", errors="replace")


def _extract_pdf_pages(content: bytes) -> List[Dict[str, Any]]:
    """Extract text page-by-page from a PDF byte buffer using pypdf, with PyMuPDF fallback."""
    pages: List[Dict[str, Any]] = []
    last_err: Exception | None = None

    try:
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(content))
        if reader.is_encrypted:
            raise ValueError("Encrypted PDFs are not supported without decryption.")
        for idx, page in enumerate(reader.pages, start=1):
            page_text = (page.extract_text() or "").replace("\x00", "").strip()
            pages.append({"chunk_id": f"page_{idx}", "page_number": idx, "text": page_text})
    except ValueError:
        raise
    except Exception as exc:
        last_err = exc

    if any(p["text"] for p in pages):
        return [p for p in pages if p["text"]]

    # Fallback to PyMuPDF if available and pypdf yielded nothing or errored
    try:
        import fitz  # type: ignore

        doc = fitz.open(stream=content, filetype="pdf")
        try:
            fitz_pages: List[Dict[str, Any]] = []
            for idx, page in enumerate(doc, start=1):
                page_text = (page.get_text() or "").replace("\x00", "").strip()
                if page_text:
                    fitz_pages.append({"chunk_id": f"page_{idx}", "page_number": idx, "text": page_text})
            if fitz_pages:
                return fitz_pages
        finally:
            doc.close()
    except Exception as exc:
        if last_err is None:
            last_err = exc

    if last_err is not None and not pages:
        raise ValueError(f"Failed to extract text from PDF: {last_err}")

    raise ValueError("No extractable text found in PDF (scanned image-only PDFs require OCR).")


def _extract_docx_text(content: bytes) -> str:
    """Extract paragraph text from a .docx archive via word/document.xml without external deps."""
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as zf:
            if "word/document.xml" not in zf.namelist():
                raise ValueError("Invalid DOCX archive: missing word/document.xml.")
            xml_bytes = zf.read("word/document.xml")
    except zipfile.BadZipFile as exc:
        raise ValueError(f"Invalid DOCX file: {exc}")

    root = ET.fromstring(xml_bytes)
    ns = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
    paragraphs: List[str] = []
    for para in root.iter(f"{ns}p"):
        runs = [node.text for node in para.iter(f"{ns}t") if node.text]
        line = "".join(runs).strip()
        if line:
            paragraphs.append(line)

    text = "\n".join(paragraphs).replace("\x00", "").strip()
    if not text:
        raise ValueError("No extractable text found in DOCX file.")
    return text


def extract_text_from_bytes(filename: str, content: bytes) -> Dict[str, Any]:
    """
    Extract plain text and page chunks from an uploaded document buffer.

    Supports PDF, DOCX, and UTF-8/plain-text formats (.txt, .md, .csv, .json, .log, .yaml, .xml).
    """
    if not content:
        raise ValueError("Uploaded file is empty.")

    safe_name = os.path.basename(filename or "uploaded_document.txt")
    ext = os.path.splitext(safe_name)[1].lower()
    is_pdf = ext == ".pdf" or content.startswith(b"%PDF")
    is_docx = ext == ".docx"

    chunks: List[Dict[str, Any]] = []

    if is_pdf:
        ext = ".pdf"
        chunks = _extract_pdf_pages(content)
        text = "\n\n".join(c["text"] for c in chunks).strip()
    elif is_docx:
        text = _extract_docx_text(content)
        chunks = [{"chunk_id": "page_1", "page_number": 1, "text": text}]
    elif ext in PLAIN_TEXT_EXTENSIONS or ext == "":
        if b"\x00" in content[:4096]:
            raise ValueError(f"Unsupported binary file format '{ext or 'unknown'}'.")
        text = _decode_text_bytes(content).strip()
        if not text:
            raise ValueError("Uploaded file contains no text.")
        chunks = [{"chunk_id": "page_1", "page_number": 1, "text": text}]
    else:
        raise ValueError(
            f"Unsupported file type '{ext}'. Supported types: {', '.join(sorted(SUPPORTED_EXTENSIONS))}"
        )

    text = text.replace("\x00", "").strip()
    chunks = [{**c, "text": (c.get("text") or "").replace("\x00", "")} for c in chunks]

    return {
        "success": True,
        "filename": safe_name,
        "extension": ext or ".txt",
        "size_bytes": len(content),
        "page_count": len(chunks),
        "char_count": len(text),
        "word_count": len(text.split()),
        "text": text,
        "chunks": chunks,
    }
