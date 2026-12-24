import io
import os
import posixpath
import zipfile
import xml.etree.ElementTree as ET
from typing import Dict, Any, List

PLAIN_TEXT_EXTENSIONS = {
    ".txt", ".md", ".csv", ".tsv", ".json", ".log", ".yaml", ".yml", ".xml", ".html", ".htm"
}
INNER_SUPPORTED_EXTENSIONS = PLAIN_TEXT_EXTENSIONS | {".pdf", ".docx"}
SUPPORTED_EXTENSIONS = INNER_SUPPORTED_EXTENSIONS | {".zip"}

MAX_ZIP_FILES = 50
MAX_ZIP_ENTRY_BYTES = 10 * 1024 * 1024  # 10 MB per extracted member
MAX_ZIP_UNCOMPRESSED_BYTES = 25 * 1024 * 1024  # 25 MB total extracted bytes per archive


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


def _extract_zip_chunks(content: bytes) -> List[Dict[str, Any]]:
    """Extract text chunks from supported document files inside a .zip archive."""
    try:
        zf = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile as exc:
        raise ValueError(f"Invalid ZIP file: {exc}")

    all_chunks: List[Dict[str, Any]] = []
    errors: List[str] = []
    extracted_files = 0
    total_bytes = 0
    next_page = 1

    with zf:
        infos = sorted(zf.infolist(), key=lambda i: i.filename.lower())
        for info in infos:
            if extracted_files >= MAX_ZIP_FILES:
                break
            raw_name = info.filename.replace("\\", "/")
            if info.is_dir() or raw_name.endswith("/"):
                continue

            # Reject path traversal and absolute paths
            if raw_name.startswith("/") or (len(raw_name) >= 2 and raw_name[1] == ":"):
                continue
            normalized = posixpath.normpath(raw_name)
            parts = normalized.split("/")
            if not normalized or normalized == "." or ".." in parts:
                continue

            basename = parts[-1]
            if "__MACOSX" in parts or basename == ".DS_Store" or basename.startswith("._"):
                continue

            entry_ext = os.path.splitext(basename)[1].lower()
            if entry_ext not in INNER_SUPPORTED_EXTENSIONS:
                continue

            if info.flag_bits & 0x1:
                errors.append(f"{normalized}: encrypted entries are not supported")
                continue

            remaining = MAX_ZIP_UNCOMPRESSED_BYTES - total_bytes
            if remaining <= 0:
                break

            read_limit = min(MAX_ZIP_ENTRY_BYTES, remaining)
            try:
                with zf.open(info, "r") as member_fp:
                    entry_bytes = member_fp.read(read_limit + 1)
            except (RuntimeError, zipfile.BadZipFile, OSError) as exc:
                errors.append(f"{normalized}: {exc}")
                continue

            if len(entry_bytes) > MAX_ZIP_ENTRY_BYTES:
                errors.append(
                    f"{normalized}: exceeds per-file size limit ({MAX_ZIP_ENTRY_BYTES // (1024 * 1024)} MB)"
                )
                continue
            if len(entry_bytes) > remaining:
                if extracted_files > 0:
                    break
                errors.append(
                    f"{normalized}: exceeds archive extraction limit ({MAX_ZIP_UNCOMPRESSED_BYTES // (1024 * 1024)} MB)"
                )
                continue

            try:
                entry_res = extract_text_from_bytes(basename, entry_bytes)
            except ValueError as exc:
                errors.append(f"{normalized}: {exc}")
                continue

            total_bytes += len(entry_bytes)
            extracted_files += 1
            entry_chunks = entry_res.get("chunks") or []
            multi_page = len(entry_chunks) > 1
            for chunk in entry_chunks:
                chunk_text = (chunk.get("text") or "").replace("\x00", "").strip()
                if not chunk_text:
                    continue
                header = (
                    f"=== {normalized} (page {chunk.get('page_number', 1)}) ==="
                    if multi_page
                    else f"=== {normalized} ==="
                )
                all_chunks.append({
                    "chunk_id": f"doc_{extracted_files}_{chunk.get('chunk_id', 'page_1')}",
                    "page_number": next_page,
                    "text": f"{header}\n{chunk_text}",
                })
                next_page += 1

    if not all_chunks:
        if errors:
            raise ValueError(
                f"No extractable documents found in ZIP archive ({'; '.join(errors[:3])})."
            )
        raise ValueError(
            "No supported documents found in ZIP archive. "
            f"Supported inner types: {', '.join(sorted(INNER_SUPPORTED_EXTENSIONS))}"
        )

    return all_chunks


def extract_text_from_bytes(filename: str, content: bytes) -> Dict[str, Any]:
    """
    Extract plain text and page chunks from an uploaded document buffer.

    Supports PDF, DOCX, ZIP archives of supported documents, and UTF-8/plain-text formats
    (.txt, .md, .csv, .tsv, .json, .log, .yaml, .yml, .xml, .html, .htm).
    """
    if not content:
        raise ValueError("Uploaded file is empty.")

    safe_name = os.path.basename(filename or "uploaded_document.txt")
    ext = os.path.splitext(safe_name)[1].lower()
    is_pdf = ext == ".pdf" or content.startswith(b"%PDF")
    is_docx = ext == ".docx"
    is_zip = ext == ".zip"

    chunks: List[Dict[str, Any]] = []

    if is_pdf:
        ext = ".pdf"
        chunks = _extract_pdf_pages(content)
        text = "\n\n".join(c["text"] for c in chunks).strip()
    elif is_docx:
        text = _extract_docx_text(content)
        chunks = [{"chunk_id": "page_1", "page_number": 1, "text": text}]
    elif is_zip:
        chunks = _extract_zip_chunks(content)
        text = "\n\n".join(c["text"] for c in chunks).strip()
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
