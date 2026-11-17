export async function readSpecFile(file) {
  if (file.size > 2 * 1024 * 1024) throw new Error('文件大小不能超过 2 MB。');
  if (/\.(txt|md)$/i.test(file.name)) return file.text();
  if (!/\.docx$/i.test(file.name)) throw new Error('请选择 .txt、.md 或 .docx 文件。');
  // DOCX is a ZIP archive. Read only word/document.xml; never execute its content.
  const bytes = new Uint8Array(await file.arrayBuffer()), view = new DataView(bytes.buffer);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('无法读取 DOCX，请确认文件未损坏。');
  let pos = view.getUint32(eocd + 16, true), xml = '';
  const count = view.getUint16(eocd + 10, true);
  for (let i = 0; i < count; i++) {
    if (view.getUint32(pos, true) !== 0x02014b50) throw new Error('DOCX 文件结构无效。');
    const method = view.getUint16(pos + 10, true), size = view.getUint32(pos + 20, true), expandedSize = view.getUint32(pos + 24, true), nameLen = view.getUint16(pos + 28, true), extraLen = view.getUint16(pos + 30, true), commentLen = view.getUint16(pos + 32, true), offset = view.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.slice(pos + 46, pos + 46 + nameLen));
    if (name === 'word/document.xml') {
      if (expandedSize > 8 * 1024 * 1024) throw new Error('文档正文过大，请精简后重试。');
      const start = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
      const data = bytes.slice(start, start + size);
      if (method === 0) xml = new TextDecoder().decode(data);
      else if (method === 8) {
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        xml = await new Response(stream).text();
      } else throw new Error('此 DOCX 的压缩格式暂不支持，请另存为标准 DOCX。');
      break;
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  if (!xml) throw new Error('DOCX 中没有可读取的正文。');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('DOCX 正文格式无效。');
  const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  return [...doc.getElementsByTagNameNS(ns, 'p')].map(p => {
    const text = [...p.getElementsByTagNameNS(ns, 't')].map(t => t.textContent).join('');
    const style = p.getElementsByTagNameNS(ns, 'pStyle')[0]?.getAttributeNS(ns, 'val') || '';
    return /^(heading\d|标题\d|title)$/i.test(style) ? `## ${text}` : text;
  }).filter(Boolean).join('\n');
}
