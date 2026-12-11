/**
 * Achica una foto en el celular antes de subirla (máximo ~700 px de lado, JPEG).
 * Así pesa poco (unos 60–120 KB) y la tienda carga rápido con datos móviles.
 */
export async function resizePhoto(file: File, max = 700, quality = 0.8, square = true): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('No se pudo leer la foto. Prueba con otra.'));
      i.src = url;
    });
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    if (square) {
      // Todas las fotos quedan cuadradas y del mismo tamaño, sobre fondo blanco, para que la tienda se vea pareja
      const side = Math.min(max, Math.max(iw, ih, 300));
      canvas.width = canvas.height = side;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, side, side);
      // Fondo claro: se muestra completa con un margen. Fondo oscuro o foto llena: se recorta al centro.
      const corner = edgeIsLight(img);
      const pad = corner ? Math.round(side * 0.06) : 0;
      const box = side - 2 * pad;
      const scale = corner ? Math.min(box / iw, box / ih) : Math.max(box / iw, box / ih);
      const w = iw * scale, h = ih * scale;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, (side - w) / 2, (side - h) / 2, w, h);
    } else {
      const scale = Math.min(1, max / Math.max(iw, ih));
      canvas.width = Math.round(iw * scale);
      canvas.height = Math.round(ih * scale);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    }
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** ¿Los bordes de la foto son claros (fondo blanco de estudio)? */
function edgeIsLight(img: HTMLImageElement) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d')!;
  x.drawImage(img, 0, 0, 32, 32);
  const d = x.getImageData(0, 0, 32, 32).data;
  let light = 0, total = 0;
  for (let i = 0; i < 32; i++) {
    for (const [px, py] of [[i, 0], [i, 31], [0, i], [31, i]]) {
      const k = (py * 32 + px) * 4;
      total++;
      if (d[k] > 225 && d[k + 1] > 225 && d[k + 2] > 225) light++;
    }
  }
  return light / total > 0.7;
}
