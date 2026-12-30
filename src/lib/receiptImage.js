/** Mengubah elemen nota menjadi gambar PNG lalu langsung mengunduhnya. */
export async function saveReceiptImage(node, trx) {
  // Dimuat saat dibutuhkan saja agar halaman awal tetap ringan.
  const { toBlob } = await import('html-to-image');
  const blob = await toBlob(node, {
    backgroundColor: '#ffffff',
    pixelRatio: 2,
    cacheBust: true,
  });
  if (!blob) throw new Error('Gagal membuat gambar nota.');

  const date = new Date(trx.transaction_date).toISOString().slice(0, 10);
  const safeName = trx.supplier_name.replace(/[^\w-]+/g, '_');
  const filename = `nota-${safeName}-${date}.png`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
