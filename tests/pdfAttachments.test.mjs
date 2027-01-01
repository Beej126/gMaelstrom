import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { addPdfAttachments } from '../src/helpers/pdfAttachments.ts';

test('embeds the original bytes, including duplicate filenames, in a new PDF', async () => {
  const original = await PDFDocument.create();
  original.addPage();
  const input = await original.save();
  const result = await addPdfAttachments(input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength), [
    { name: 'note.txt', mimeType: 'text/plain', data: new Uint8Array([65, 66]) },
    { name: 'note.txt', mimeType: 'text/plain', data: new Uint8Array([67, 68]) },
  ]);
  const pdf = await PDFDocument.load(result);
  assert.equal(pdf.getPageCount(), 1);
  const tree = pdf.catalog.lookup(PDFName.of('Names'), PDFDict).lookup(PDFName.of('EmbeddedFiles'), PDFDict);
  const names = tree.lookup(PDFName.of('Names'), PDFArray);
  assert.equal(names.size(), 4);
  const files = [];
  for (let i = 0; i < names.size(); i += 2) {
    const name = names.get(i).decodeText();
    const spec = names.lookup(i + 1, PDFDict);
    const stream = spec.lookup(PDFName.of('EF'), PDFDict).lookup(PDFName.of('F'), PDFRawStream);
    files.push([name, [...decodePDFRawStream(stream).decode()]]);
  }
  assert.deepEqual(files, [['note.txt', [65, 66]], ['note (2).txt', [67, 68]]]);
  await assert.rejects(addPdfAttachments(result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength), []), /already contains embedded files/);
});
