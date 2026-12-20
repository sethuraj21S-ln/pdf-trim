(() => {
  "use strict";

  const { PDFDocument, degrees, rgb } = window.PDFLib;

  const dropZone = document.getElementById("dropZone");
  const fileInput = document.getElementById("fileInput");
  const fileInfo = document.getElementById("fileInfo");
  const fileNameEl = document.getElementById("fileName");
  const fileStatsEl = document.getElementById("fileStats");
  const changeFileBtn = document.getElementById("changeFileBtn");
  const controls = document.getElementById("controls");
  const startInput = document.getElementById("startPage");
  const endInput = document.getElementById("endPage");
  const twoColBtn = document.getElementById("twoColBtn");
  const twoColHint = document.getElementById("twoColHint");
  const twoColBadge = document.getElementById("twoColBadge");
  const summaryEl = document.getElementById("summary");
  const previewBtn = document.getElementById("previewBtn");
  const downloadBtn = document.getElementById("downloadBtn");
  const statusMsg = document.getElementById("statusMsg");
  const previewModal = document.getElementById("previewModal");
  const previewBackdrop = document.getElementById("previewBackdrop");
  const previewMeta = document.getElementById("previewMeta");
  const previewFrame = document.getElementById("previewFrame");
  const openTabLink = document.getElementById("openTabLink");
  const closePreviewBtn = document.getElementById("closePreviewBtn");
  const modalCloseBtn = document.getElementById("modalCloseBtn");
  const modalDownloadBtn = document.getElementById("modalDownloadBtn");

  let sourceDoc = null;
  let totalPages = 0;
  let originalBaseName = "document";
  let twoColumnEnabled = false;
  let isProcessing = false;
  let previewObjectUrl = null;
  let currentPreview = null;

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function showStatus(message, type) {
    statusMsg.textContent = message;
    statusMsg.className = `status ${type}`;
  }

  function clearStatus() {
    statusMsg.textContent = "";
    statusMsg.className = "status hidden";
  }

  function parsePageRange() {
    const startRaw = startInput.value.trim();
    const endRaw = endInput.value.trim();

    if (!startRaw || !endRaw) {
      return { valid: false, message: "Enter both a start page and an end page." };
    }

    const start = Number(startRaw);
    const end = Number(endRaw);

    if (!Number.isInteger(start) || !Number.isInteger(end)) {
      return { valid: false, message: "Page numbers must be whole numbers." };
    }

    if (start < 1 || end < 1) {
      return { valid: false, message: "Page numbers must be at least 1." };
    }

    if (start > totalPages || end > totalPages) {
      return { valid: false, message: `Page numbers must be between 1 and ${totalPages}.` };
    }

    if (start > end) {
      return { valid: false, message: "Start page cannot be greater than end page." };
    }

    return { valid: true, start, end, count: end - start + 1 };
  }

  function updateUI() {
    twoColBtn.setAttribute("aria-pressed", String(twoColumnEnabled));
    twoColBadge.textContent = twoColumnEnabled ? "ON" : "OFF";
    twoColHint.textContent = twoColumnEnabled
      ? "On — 2 pages placed side-by-side per sheet"
      : "Off — download 1 page per sheet";

    if (!sourceDoc) {
      previewBtn.disabled = true;
      downloadBtn.disabled = true;
      return;
    }

    const range = parsePageRange();
    startInput.classList.toggle("invalid", !range.valid);
    endInput.classList.toggle("invalid", !range.valid);

    if (!range.valid) {
      summaryEl.textContent = range.message;
      summaryEl.className = "summary invalid";
      previewBtn.disabled = true;
      downloadBtn.disabled = true;
      return;
    }

    const pageWord = range.count === 1 ? "page" : "pages";
    const rangeLabel =
      range.start === range.end
        ? `Page ${range.start}`
        : `Pages ${range.start}–${range.end}`;

    if (twoColumnEnabled) {
      const sheetCount = Math.ceil(range.count / 2);
      const sheetWord = sheetCount === 1 ? "sheet" : "sheets";
      summaryEl.textContent = `${rangeLabel} (${range.count} ${pageWord}) → ${sheetCount} output ${sheetWord} in 2 columns`;
    } else {
      summaryEl.textContent = `${rangeLabel} selected (${range.count} ${pageWord} of ${totalPages})`;
    }

    summaryEl.className = "summary";
    previewBtn.disabled = isProcessing;
    downloadBtn.disabled = isProcessing;
  }

  async function loadPdfFile(file) {
    clearStatus();

    const looksLikePdf =
      file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    if (!looksLikePdf) {
      showStatus("Please select a valid PDF file.", "error");
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const loadedDoc = await PDFDocument.load(buffer);
      const count = loadedDoc.getPageCount();

      if (count < 1) {
        showStatus("This PDF has no pages.", "error");
        return;
      }

      closePreview();
      sourceDoc = loadedDoc;
      totalPages = count;
      originalBaseName = file.name.replace(/\.pdf$/i, "") || "document";

      fileNameEl.textContent = file.name;
      fileStatsEl.textContent = `${totalPages} ${totalPages === 1 ? "page" : "pages"} · ${formatBytes(file.size)}`;

      startInput.min = "1";
      startInput.max = String(totalPages);
      startInput.value = "1";
      endInput.min = "1";
      endInput.max = String(totalPages);
      endInput.value = String(totalPages);

      dropZone.classList.add("hidden");
      fileInfo.classList.remove("hidden");
      controls.classList.remove("hidden");

      updateUI();
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      if (msg.toLowerCase().includes("encrypt")) {
        showStatus("This PDF is password-protected and cannot be trimmed here.", "error");
      } else {
        showStatus("Could not read this PDF file. Please try another file.", "error");
      }
    }
  }

  function getVisualPageInfo(page) {
    const { width, height } = page.getSize();
    const rawAngle = page.getRotation().angle || 0;
    const rotation = ((rawAngle % 360) + 360) % 360;
    const isSwapped = rotation === 90 || rotation === 270;
    return {
      rotation,
      visualWidth: isSwapped ? height : width,
      visualHeight: isSwapped ? width : height,
    };
  }

  function drawEmbeddedPageCentered(targetPage, embeddedPage, visualInfo, cellX, cellY, cellW, cellH) {
    const scale = Math.min(cellW / visualInfo.visualWidth, cellH / visualInfo.visualHeight);
    const drawW = visualInfo.visualWidth * scale;
    const drawH = visualInfo.visualHeight * scale;
    const centerX = cellX + cellW / 2;
    const centerY = cellY + cellH / 2;

    let x = centerX - drawW / 2;
    let y = centerY - drawH / 2;
    let rotate;

    if (visualInfo.rotation === 90) {
      x = centerX - drawW / 2;
      y = centerY + drawH / 2;
      rotate = degrees(-90);
    } else if (visualInfo.rotation === 180) {
      x = centerX + drawW / 2;
      y = centerY + drawH / 2;
      rotate = degrees(180);
    } else if (visualInfo.rotation === 270) {
      x = centerX + drawW / 2;
      y = centerY - drawH / 2;
      rotate = degrees(90);
    }

    const options = { x, y, xScale: scale, yScale: scale };
    if (rotate) {
      options.rotate = rotate;
    }

    targetPage.drawPage(embeddedPage, options);
  }

  async function buildTwoColumnPdf(indices) {
    const outputDoc = await PDFDocument.create();
    const sourcePages = indices.map((idx) => sourceDoc.getPage(idx));
    const visualInfos = sourcePages.map(getVisualPageInfo);
    const embeddedPages = await outputDoc.embedPages(sourcePages);

    for (let i = 0; i < embeddedPages.length; i += 2) {
      const leftEmbedded = embeddedPages[i];
      const leftInfo = visualInfos[i];
      const rightEmbedded = embeddedPages[i + 1] || null;
      const rightInfo = visualInfos[i + 1] || null;

      const cellW = rightInfo
        ? Math.max(leftInfo.visualWidth, rightInfo.visualWidth)
        : leftInfo.visualWidth;
      const cellH = rightInfo
        ? Math.max(leftInfo.visualHeight, rightInfo.visualHeight)
        : leftInfo.visualHeight;

      const margin = Math.round(Math.min(cellW, cellH) * 0.03);
      const gap = Math.round(cellW * 0.04);
      const sheetW = margin * 2 + cellW * 2 + gap;
      const sheetH = margin * 2 + cellH;

      const sheet = outputDoc.addPage([sheetW, sheetH]);

      drawEmbeddedPageCentered(sheet, leftEmbedded, leftInfo, margin, margin, cellW, cellH);

      if (rightEmbedded && rightInfo) {
        const dividerX = margin + cellW + gap / 2;
        sheet.drawLine({
          start: { x: dividerX, y: margin },
          end: { x: dividerX, y: sheetH - margin },
          thickness: 0.75,
          color: rgb(0.82, 0.85, 0.89),
        });

        drawEmbeddedPageCentered(
          sheet,
          rightEmbedded,
          rightInfo,
          margin + cellW + gap,
          margin,
          cellW,
          cellH
        );
      }
    }

    return outputDoc.save();
  }

  async function buildTrimmedPdf(indices) {
    const outputDoc = await PDFDocument.create();
    const copiedPages = await outputDoc.copyPages(sourceDoc, indices);
    copiedPages.forEach((page) => outputDoc.addPage(page));
    return outputDoc.save();
  }

  function triggerDownload(pdfBytes, filename) {
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    triggerDownloadFromUrl(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function triggerDownloadFromUrl(url, filename) {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function generateOutput(range) {
    const indices = [];
    for (let pageNum = range.start; pageNum <= range.end; pageNum += 1) {
      indices.push(pageNum - 1);
    }

    const pdfBytes = twoColumnEnabled
      ? await buildTwoColumnPdf(indices)
      : await buildTrimmedPdf(indices);

    const pageSuffix =
      range.start === range.end
        ? `page_${range.start}`
        : `pages_${range.start}-${range.end}`;
    const layoutSuffix = twoColumnEnabled ? "_2col" : "";
    const outName = `${originalBaseName}_${pageSuffix}${layoutSuffix}.pdf`;

    const isTwoCol = twoColumnEnabled;
    const outputCount = isTwoCol ? Math.ceil(range.count / 2) : range.count;
    const summaryText = isTwoCol
      ? `${outName} (${outputCount} ${outputCount === 1 ? "sheet" : "sheets"}, 2 columns)`
      : `${outName} (${outputCount} ${outputCount === 1 ? "page" : "pages"})`;

    return { pdfBytes, outName, summaryText };
  }

  function closePreview() {
    previewModal.classList.add("hidden");
    document.body.classList.remove("modal-open");
    previewFrame.removeAttribute("src");
    openTabLink.href = "#";
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
    currentPreview = null;
  }

  async function handlePreview() {
    if (!sourceDoc || isProcessing) return;

    const range = parsePageRange();
    if (!range.valid) {
      updateUI();
      return;
    }

    clearStatus();
    isProcessing = true;
    previewBtn.disabled = true;
    downloadBtn.disabled = true;
    previewBtn.textContent = "Loading preview…";

    try {
      const result = await generateOutput(range);
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
      const blob = new Blob([result.pdfBytes], { type: "application/pdf" });
      previewObjectUrl = URL.createObjectURL(blob);
      currentPreview = result;

      previewMeta.textContent = result.summaryText;
      previewFrame.src = previewObjectUrl;
      openTabLink.href = previewObjectUrl;

      previewModal.classList.remove("hidden");
      document.body.classList.add("modal-open");
      closePreviewBtn.focus();
    } catch (err) {
      console.error(err);
      showStatus("Something went wrong while generating the preview.", "error");
    } finally {
      isProcessing = false;
      previewBtn.textContent = "Preview";
      updateUI();
    }
  }

  async function handleDownload() {
    if (!sourceDoc || isProcessing) return;

    const range = parsePageRange();
    if (!range.valid) {
      updateUI();
      return;
    }

    clearStatus();
    isProcessing = true;
    previewBtn.disabled = true;
    downloadBtn.disabled = true;
    downloadBtn.textContent = "Preparing PDF…";

    try {
      const result = await generateOutput(range);
      triggerDownload(result.pdfBytes, result.outName);
      showStatus(`Downloaded ${result.summaryText}.`, "success");
    } catch (err) {
      console.error(err);
      showStatus("Something went wrong while creating the PDF.", "error");
    } finally {
      isProcessing = false;
      downloadBtn.textContent = "Download PDF";
      updateUI();
    }
  }

  // Event listeners
  dropZone.addEventListener("click", () => fileInput.click());
  dropZone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fileInput.click();
    }
  });

  changeFileBtn.addEventListener("click", () => {
    fileInput.value = "";
    fileInput.click();
  });

  fileInput.addEventListener("change", () => {
    const file = fileInput.files && fileInput.files[0];
    if (file) {
      loadPdfFile(file);
    }
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropZone.classList.add("dragover");
    });
  });

  ["dragleave", "drop"].forEach((eventName) => {
    dropZone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dropZone.classList.remove("dragover");
    });
  });

  dropZone.addEventListener("drop", (event) => {
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) {
      loadPdfFile(file);
    }
  });

  startInput.addEventListener("input", () => {
    clearStatus();
    updateUI();
  });

  endInput.addEventListener("input", () => {
    clearStatus();
    updateUI();
  });

  twoColBtn.addEventListener("click", () => {
    twoColumnEnabled = !twoColumnEnabled;
    clearStatus();
    updateUI();
  });

  previewBtn.addEventListener("click", handlePreview);
  downloadBtn.addEventListener("click", handleDownload);

  closePreviewBtn.addEventListener("click", closePreview);
  modalCloseBtn.addEventListener("click", closePreview);
  previewBackdrop.addEventListener("click", closePreview);

  modalDownloadBtn.addEventListener("click", () => {
    if (previewObjectUrl && currentPreview) {
      triggerDownloadFromUrl(previewObjectUrl, currentPreview.outName);
      showStatus(`Downloaded ${currentPreview.summaryText}.`, "success");
    } else {
      handleDownload();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !previewModal.classList.contains("hidden")) {
      closePreview();
    }
  });
})();
