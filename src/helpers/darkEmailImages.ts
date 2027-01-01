// Detect dark, mostly neutral marks on transparent backgrounds without relying
// on image names or dimensions. A small canvas bounds pixel-analysis work even
// when the original image is a large heading.
export function isDarkTransparentMark(pixels: Uint8ClampedArray): boolean {
  let transparent = 0;
  let visible = 0;
  let dark = 0;
  let neutral = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const [red, green, blue, alpha] = pixels.slice(i, i + 4);
    if (alpha < 26) {
      transparent++;
      continue;
    }
    visible++;
    if ((0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255 < 0.4) dark++;
    if (Math.max(red, green, blue) - Math.min(red, green, blue) <= 64) neutral++;
  }
  const total = pixels.length / 4;
  return total > 0 && visible / total >= 0.01 && transparent / total >= 0.1 &&
    dark / visible >= 0.8 && neutral / visible >= 0.85;
}

export async function analyzeDarkTransparentImage(url: string): Promise<boolean> {
  // A CORS request is necessary to read pixels from cross-origin images.
  // Do not send credentials or use a proxy if the server denies access.
  const response = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'force-cache' });
  if (!response.ok) return false;
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) return false;
  const objectURL = URL.createObjectURL(blob);
  try {
    const loadedImage = new Image();
    loadedImage.src = objectURL;
    await loadedImage.decode();
    if (!loadedImage.naturalWidth || !loadedImage.naturalHeight) return false;
    const canvas = document.createElement('canvas');
    // Sample each dimension independently so very wide headings still have
    // enough vertical detail for their transparent pixels to be represented.
    canvas.width = Math.min(64, loadedImage.naturalWidth);
    canvas.height = Math.min(64, loadedImage.naturalHeight);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return false;
    context.imageSmoothingEnabled = false;
    context.drawImage(loadedImage, 0, 0, canvas.width, canvas.height);
    return isDarkTransparentMark(context.getImageData(0, 0, canvas.width, canvas.height).data);
  } finally {
    URL.revokeObjectURL(objectURL);
  }
}

function isOnDarkSurface(image: HTMLImageElement, root: ShadowRoot): boolean {
  let element: Element | null = image.parentElement;
  while (element) {
    const match = getComputedStyle(element).backgroundColor.match(/^rgba?\(([^)]+)\)$/);
    if (match) {
      const parts = match[1].split(',').map(Number);
      const alpha = parts.length > 3 ? parts[3] : 1;
      if (alpha >= 0.99) {
        return (0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]) / 255 < 0.45;
      }
      // Do not guess the resulting contrast of translucent backgrounds.
      if (alpha > 0) return false;
    }
    element = element.parentElement || (element === root.host ? null : root.contains(element) ? root.host : null);
  }
  return false;
}

export function improveDarkEmailImages(root: ShadowRoot): void {
  const cache = new Map<string, Promise<boolean>>();
  root.querySelectorAll('img').forEach(image => {
    const inspect = () => {
      // Exclude tracking pixels; do not otherwise limit image dimensions.
      if (image.naturalWidth <= 1 || image.naturalHeight <= 1 || !image.currentSrc || !isOnDarkSurface(image, root)) return;
      const url = image.currentSrc;
      let result = cache.get(url);
      if (!result) {
        result = analyzeDarkTransparentImage(url).catch(() => false);
        cache.set(url, result);
      }
      void result.then(shouldBrighten => {
        if (shouldBrighten && root.contains(image) && image.currentSrc === url && isOnDarkSurface(image, root)) {
          image.setAttribute('data-email-dark-image', '');
        }
      });
    };
    image.addEventListener('load', inspect, { once: true });
    if (image.complete && image.naturalWidth) inspect();
  });
}
