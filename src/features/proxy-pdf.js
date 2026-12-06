async function downloadProxyPdf(deckName, cards, artwork) {
  await import('/assets/pdf-lib.min.js');
  const { PDFDocument, PageSizes, PrintScaling, StandardFonts, grayscale } = globalThis.PDFLib;
  const pdf = await PDFDocument.create();
  pdf.setTitle(deckName + ' proxies');
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);

  const requests = new Map();
  const loadImage = (url) => {
    if (!requests.has(url)) {
      requests.set(
        url,
        (async () => {
          try {
            const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
            if (!response.ok) return null;
            const bytes = new Uint8Array(await response.arrayBuffer());
            if (bytes[0] === 0xff && bytes[1] === 0xd8) return await pdf.embedJpg(bytes);
            if (bytes[0] === 0x89 && bytes[1] === 0x50) return await pdf.embedPng(bytes);
          } catch (error) {
            // Try the next supplied image size or use a named placeholder.
          }
          return null;
        })(),
      );
    }
    return requests.get(url);
  };
  const images = await runLimited(cards, async (card) => {
    for (const url of artwork(card)) {
      const image = await loadImage(url);
      if (image) return image;
    }
    return null;
  });

  const missing = images.filter((image) => !image).length;
  const font = missing ? await pdf.embedFont(StandardFonts.Helvetica) : null;
  const supported = new Set(font?.getCharacterSet());
  const mm = 72 / 25.4;
  const width = 63 * mm;
  const height = 88 * mm;
  const gap = 2 * mm;
  const [pageWidth, pageHeight] = PageSizes.A4;
  const left = (pageWidth - 3 * width - 2 * gap) / 2;
  const top = (pageHeight + 3 * height + 2 * gap) / 2;
  let page;

  cards.forEach((card, index) => {
    const slot = index % 9;
    if (!slot) page = pdf.addPage(PageSizes.A4);
    const x = left + (slot % 3) * (width + gap);
    const y = top - Math.floor(slot / 3) * (height + gap) - height;
    const image = images[index];
    if (image) {
      page.drawImage(image, { x, y, width, height });
      return;
    }
    page.drawRectangle({ x, y, width, height, borderWidth: 0.5, borderColor: grayscale(0.4) });
    const name = Array.from(card.name, (character) =>
      supported.has(character.codePointAt(0)) && !/\s/.test(character)
        ? character
        : /\s/.test(character)
          ? ' '
          : '?',
    ).join('');
    const size = Math.min(11, (width - 16) / Math.max(1, font.widthOfTextAtSize(name, 1)));
    page.drawText(name, { x: x + 8, y: y + height / 2, size, font });
  });
  const url = URL.createObjectURL(new Blob([await pdf.save()], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  const filename = deckName.replace(/[^\w\- ]+/g, '').trim() || 'deckhand-deck';
  link.download = filename + ' - proxies.pdf';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return missing;
}

/* ── Proxy sheet ─ nine 63×88 mm cards per A4, printed from the browser ── */
function openProxySheet(d) {
  const imgs = deckLeaders(d)
    .concat(d.cards)
    .map((c) => cardImageMed(c))
    .filter(Boolean);
  if (!imgs.length) {
    toast('No card images to print yet.');
    return;
  }
  const w = window.open('', '_blank');
  if (!w) {
    toast('Allow pop-ups to print proxies.');
    return;
  }
  w.document
    .write(`<html><head><title>${escapeHtml(d.name)} — proxies</title><style>@page{size:A4;margin:8mm;}*{margin:0;padding:0;}body{display:flex;flex-wrap:wrap;align-content:flex-start;}img{width:63mm;height:88mm;object-fit:cover;display:block;page-break-inside:avoid;}
</style></head><body>${imgs.map((u) => `<img src="${u}">`).join('')}<script>window.onload=()=>setTimeout(()=>window.print(),400);<\/script></body></html>`);
  w.document.close();
}
