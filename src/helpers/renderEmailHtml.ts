import { cleanRedirectLink, type LinkRule } from './linkRules';
import { improveDarkEmailImages } from './darkEmailImages';

// A message can contain broad selectors (for example, `div` or `td`). Keep
// those rules inside the message instead of letting them restyle the app.
export function renderEmailHtml(host: HTMLElement, html: string, isDarkMode = false, linkRules: LinkRule[] = []): void {
  const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    img { max-width: 100%; }
    img[data-email-fixed-small-image] { max-width: none; }
    img[data-email-dark-image] { filter: invert(1) hue-rotate(180deg) brightness(0.88) !important; }
    ${isDarkMode ? 'img { mix-blend-mode: normal !important; }' : ''}
    a { color: var(--email-link-color, inherit); }
    a[data-email-muted-link], a[data-email-neutral-link], a[data-email-colored-surface-link] { color: inherit; }
    a[data-email-muted-link]:hover, a[data-email-muted-link]:focus-visible,
    a[data-email-neutral-link]:hover, a[data-email-neutral-link]:focus-visible {
      color: inherit;
      text-decoration: underline;
    }
    a[data-email-colored-surface-link]:hover, a[data-email-colored-surface-link]:focus-visible { color: inherit; }
  `;
  const content = document.createElement('div');
  content.innerHTML = html;
  content.querySelectorAll<HTMLAnchorElement>('a[href]').forEach(link => {
    const href = link.getAttribute('href');
    if (href) link.setAttribute('href', cleanRedirectLink(href, linkRules));
  });
  // A percentage max-width can collapse explicitly sized avatars inside
  // auto-sized table cells. Preserve small pixel widths supplied by senders.
  content.querySelectorAll<HTMLImageElement>('img[width]').forEach(image => {
    const width = Number(image.getAttribute('width'));
    const inlineWidth = image.style.width;
    const fixedInlineWidth = inlineWidth.match(/^(\d+(?:\.\d+)?)px$/i);
    if (width > 1 && width <= 64 && (!inlineWidth || (fixedInlineWidth && Number(fixedInlineWidth[1]) <= 64))) {
      image.setAttribute('data-email-fixed-small-image', '');
    }
  });
  if (isDarkMode) {
    // Digests often wrap almost every headline and description in links. In
    // those messages, use normal text color for the content and keep short,
    // explicit calls to action blue. Normal emails keep their link colors.
    const textWalker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    let textLength = 0;
    while (textWalker.nextNode()) {
      const node = textWalker.currentNode;
      if (!node.parentElement?.closest('style, script')) {
        textLength += (node.textContent || '').replace(/\s/g, '').length;
      }
    }
    const links = Array.from(content.querySelectorAll('a[href]'));
    const linkedLength = links.reduce((sum, link) => sum + (link.textContent || '').replace(/\s/g, '').length, 0);
    if (textLength >= 100 && linkedLength / textLength >= 0.6) {
      links.forEach(link => {
        const text = (link.textContent || '').trim();
        if (!/^(read more|view more|learn more|unsubscribe)\b/i.test(text)) {
          link.setAttribute('data-email-muted-link', '');
        }
      });
    }
  }
  root.replaceChildren(style, content);
  if (isDarkMode) improveDarkEmailImages(root);
}

