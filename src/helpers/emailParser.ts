import { adaptEmailTextColor, darkEmailSurfaceColor, hasReadableEmailColorPair, isDarkNeutralEmailColor } from './darkEmailSurfaceColor';
import { GMessage } from "../services/gMailApi";
import type { gmail_v1 } from "googleapis"; //be SUPER CAREFUL to import only types ... without "type" it could severly expand the runtime bundle size!!

export const getFromHeaderValue = (message?: GMessage | null): string => {
  if (!message) return '';
  const headers = message.payload?.headers || [];
  const fromHeader = headers.find(h => h.name?.toLowerCase() === 'from');
  return fromHeader?.value?.trim() ?? '';
};

export const getHeaderValue = (message: GMessage | null | undefined, headerName: string): string => {
  if (!message) return '';
  return message.payload?.headers?.find(header => header.name?.toLowerCase() === headerName.toLowerCase())?.value ?? '';
};

export const getFromParts = (message?: GMessage | null): { name: string; address?: string } => {
  const rawFrom = getFromHeaderValue(message);
  if (!rawFrom) return { name: '' };

  const bracketMatch = rawFrom.match(/^\s*["']?(.+?)["']?\s*<([^>]+)>\s*$/);
  if (bracketMatch) {
    return {
      name: bracketMatch[1].trim(),
      address: bracketMatch[2].trim(),
    };
  }

  return { name: rawFrom };
};

// Extract the 'From' field from a Gmail message
export const getFrom = (message?: GMessage | null): string => {
  return getFromParts(message).name;
};

// Extract the 'To' field from a Gmail message
export const getTo = (message: GMessage): string[] => {
  const headers = message.payload?.headers || [];
  const toHeader = headers.find(h => h.name?.toLowerCase() === 'to');
  if (!toHeader?.value) return [];
  // Split by comma and trim
  return toHeader.value.split(',').map(addr => addr.trim());
};

// Extract the 'Subject' field from a Gmail message
export const getSubject = (message?: GMessage | null): string => {
  if (!message) return '';
  const headers = message.payload?.headers || [];
  const subjectHeader = headers.find(h => h.name?.toLowerCase() === 'subject');
  return subjectHeader?.value || '';
};

// Extract the date from a Gmail message (as ISO string)
export const getDate = (message?: GMessage | null): string => {
  if (!message) return '';
  const headers = message.payload?.headers || [];
  const dateHeader = headers.find(h => h.name?.toLowerCase() === 'date');
  if (!dateHeader?.value) return '';
  // Try to parse the date string
  const date = new Date(dateHeader.value);
  return isNaN(date.getTime()) ? '' : date.toISOString();
};

export const getMessageDateValue = (message: GMessage | null | undefined): number => {
  const rawDate = getHeaderValue(message, 'Date');
  const parsedDate = rawDate ? Date.parse(rawDate) : NaN;
  return Number.isNaN(parsedDate) ? 0 : parsedDate;
};

// Check if a Gmail message is read
export const isRead = (message?: GMessage | null): boolean => {
  if (!message) return true;
  return !(message.labelIds || []).includes('UNREAD');
};

// Check if a Gmail message is starred
export const isStarred = (message: GMessage): boolean => {
  return (message.labelIds || []).includes('STARRED');
};


export const normalizeBase64Data = (data: string): string => {
  if (!data) return '';

  const sanitized = data.replace(/-/g, '+').replace(/_/g, '/');
  const padding = '='.repeat((4 - sanitized.length % 4) % 4);
  return sanitized + padding;
};

const decodeBase64BinaryString = (data: string): string => atob(normalizeBase64Data(data));

export const decodeBase64ToBytes = (data: string): Uint8Array => {
  const binary = decodeBase64BinaryString(data);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
};

export const bytesToArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
};

export const decodeBase64ToArrayBuffer = (data: string): ArrayBuffer => {
  return bytesToArrayBuffer(decodeBase64ToBytes(data));
};

const countMatchingBytes = (bytes: Uint8Array, startIndex: number, expectedValue: number): number => {
  let matches = 0;

  for (let index = startIndex; index < bytes.length; index += 2) {
    if (bytes[index] === expectedValue) {
      matches += 1;
    }
  }

  return matches;
};

const stripBom = (text: string): string => text.replace(/^\uFEFF/, '');

export const decodeTextBytes = (bytes: Uint8Array): string => {
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return stripBom(new TextDecoder('utf-16le', { fatal: false }).decode(bytes));
    }

    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return stripBom(new TextDecoder('utf-16be', { fatal: false }).decode(bytes));
    }
  }

  if (bytes.length >= 4) {
    const evenNullRatio = countMatchingBytes(bytes, 0, 0) / Math.ceil(bytes.length / 2);
    const oddNullRatio = countMatchingBytes(bytes, 1, 0) / Math.max(Math.floor(bytes.length / 2), 1);

    if (oddNullRatio > 0.3 && evenNullRatio < 0.1) {
      return stripBom(new TextDecoder('utf-16le', { fatal: false }).decode(bytes));
    }

    if (evenNullRatio > 0.3 && oddNullRatio < 0.1) {
      return stripBom(new TextDecoder('utf-16be', { fatal: false }).decode(bytes));
    }
  }

  return stripBom(new TextDecoder('utf-8', { fatal: false }).decode(bytes));
};

// Helper function to decode base64 content
export const decodeBase64 = (data: string): string => {
  if (!data) return '';

  const base64 = normalizeBase64Data(data);
  
  try {
    // First attempt: try to decode as UTF-8
    return decodeURIComponent(
      atob(base64)
        .split('')
        .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
  } catch {
    try {
      // Second attempt: decode directly
      const decoded = decodeBase64BinaryString(data);
      
      // Check for charset specification in the content
      const charsetMatch = decoded.match(/charset=["']?([^"'>\s]+)/i);
      if (charsetMatch && charsetMatch[1].toLowerCase() !== 'utf-8') {
        console.info(`Detected charset: ${charsetMatch[1]}, using fallback decoding`);
        
        // For known charsets, we could add special handling here
        // Currently we'll just return the decoded string as-is
      }
      
      // Check for HTML content indicators
      const isHtml = decoded.includes('<html') || decoded.includes('<body') || 
                     decoded.includes('<div') || decoded.includes('<span') ||
                     decoded.includes('<p>') || decoded.includes('<table');
      
      // For HTML content, do minimal processing
      if (isHtml) {
        // Handle potential UTF-8 BOM (Byte Order Mark)
        if (decoded.charCodeAt(0) === 0xFEFF) {
          return decoded.substring(1);
        }
        return decoded;
      }
      
      // For plain text, handle line breaks and ensure proper display
      return decoded.replace(/\r\n|\r|\n/g, '<br/>');
    } catch (e2) {
      console.error('Failed to decode base64 content:', e2);
      return 'Content could not be decoded properly';
    }
  }
};

// Helper function to sanitize HTML content for safe rendering
export const sanitizeHtmlContent = (html: string): string => {
  if (!html) return '';

  // Remove potentially dangerous script tags
  let sanitized = html.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');

  // Fix meta tag content attributes: replace ';' with ',' for key-value pairs and remove empty pairs
  sanitized = sanitized.replace(/(<meta[^>]*content=["'])([^"'>]+)(["'][^>]*>)/gi, (_unused, p1, p2, p3) => {
    let parts = p2.split(/[,;]/).map((part: string) => part.trim());
    // Remove empty key-value pairs (e.g., width=; or =value)
    parts = parts.filter((part: string) => {
      if (!part) return false;
      const [key, value] = part.split('=');
      if (!key || !key.trim()) return false;
      if (value !== undefined && !value.trim()) return false;
      return true;
    });
    const fixed = parts.join(', ');
    return p1 + fixed + p3;
  });

  // Handle mailto: links to open in a new tab
  sanitized = sanitized.replace(
    /href=["']mailto:([^"']+)["']/gi,
    'href="mailto:$1" rel="noopener noreferrer"'
  );

  // Handle external links to open in a new tab
  sanitized = sanitized.replace(
    /href=["'](http[s]?:\/\/[^"']+)["']/gi,
    'href="$1" target="_blank" rel="noopener noreferrer"'
  );

  // Don't replace CID references with placeholders here
  // They should be replaced with actual image data using replaceInlineAttachments
  
  return sanitized;
};

// Some email buttons put their fill on a table cell and their text color on
// a nested link. Require an isolated, padded block link with an explicit color
// before using the lower contrast threshold reserved for buttons.
const hasExplicitButtonOnBackground = (node: HTMLElement, background: string): boolean => {
  if (!background || !['A', 'DIV', 'TD', 'TABLE'].includes(node.tagName)) return false;
  const normalize = (text: string | null): string => (text || '').replace(/\s+/g, ' ').trim();
  const nodeText = normalize(node.textContent);
  if (!nodeText) return false;
  const links = node.tagName === 'A' ? [node as HTMLAnchorElement] : Array.from(node.querySelectorAll<HTMLAnchorElement>('a[href]'));
  return links.some(link => {
    if (!link.hasAttribute('href') || normalize(link.textContent) !== nodeText) return false;
    if (!['block', 'inline-block'].includes(link.style.display)) return false;
    const padding = [link.style.paddingTop, link.style.paddingRight, link.style.paddingBottom, link.style.paddingLeft];
    if (!padding.some(value => parseFloat(value) > 0)) return false;
    if (!hasReadableEmailColorPair(link.style.color || link.getAttribute('color') || '', background, 3)) return false;

    // An intervening different fill changes the actual background behind the link.
    const probe = document.createElement('span');
    probe.style.color = background;
    const normalizedBackground = probe.style.color;
    for (let parent = link.parentElement; parent && parent !== node; parent = parent.parentElement) {
      const fill = parent.style.backgroundColor || parent.getAttribute('bgcolor') || '';
      if (fill && fill !== 'transparent') {
        probe.style.color = '';
        probe.style.color = fill;
        if (!probe.style.color || probe.style.color !== normalizedBackground) return false;
      }
    }
    return true;
  });
};

// Some buttons put both colors on a block inside the link, with padding on a
// nested span. Keep this limited to an isolated, visibly padded link label.
const hasButtonLabelColors = (node: HTMLElement, foreground: string, background: string): boolean => {
  const link = node.closest('a[href]');
  const normalize = (text: string | null) => (text || '').replace(/\s+/g, ' ').trim();
  if (!link || !normalize(node.textContent) || normalize(link.textContent) !== normalize(node.textContent)) return false;
  if (!['block', 'inline-block'].includes(node.style.display)) return false;
  if (!hasReadableEmailColorPair(foreground, background, 3)) return false;
  return [node, ...Array.from(node.querySelectorAll<HTMLElement>('*'))].some(element =>
    [element.style.paddingTop, element.style.paddingRight, element.style.paddingBottom, element.style.paddingLeft]
      .some(value => parseFloat(value) > 0));
};

// Process email content for dark mode compatibility
export const processEmailContentForDarkMode = (htmlContent: string, isDarkMode: boolean, darkBackground = '#262626'): string => {
  if (!isDarkMode || !htmlContent) return htmlContent;
  
  // Create a temporary DOM element to manipulate the HTML
  // A detached element in the live document can still start image requests.
  // Parse in an inert document so requests begin only in the displayed message.
  const tempDiv = document.implementation.createHTMLDocument('').createElement('div');
  tempDiv.innerHTML = htmlContent;

  // Record explicit sender colors before converting them. A linked headline
  // styled as ordinary dark text should inherit the dark-mode text color;
  // links explicitly styled blue and links without a sender color stay blue.
  tempDiv.querySelectorAll<HTMLAnchorElement>('a[href]').forEach(link => {
    const styledText = [link, ...Array.from(link.querySelectorAll<HTMLElement>('*'))]
      .filter(element => !!element.textContent?.trim())
      .map(element => element.style.color || element.getAttribute('color') || '')
      .filter(Boolean);
    if (styledText.length > 0 && styledText.every(isDarkNeutralEmailColor)) {
      link.setAttribute('data-email-neutral-link', '');
    }
  });
  
  // Process all elements to remove color styling
  const processNode = (node: HTMLElement, inheritedColoredBackground = '', inheritedContrast = 4.5, inheritedSurface = darkBackground) => {
    let childColoredBackground = inheritedColoredBackground;
    let childContrast = inheritedContrast;
    let childSurface = inheritedSurface;
    // Remove inline color styles
    if (node.style) {
      const originalBackground = node.style.backgroundColor || node.getAttribute('bgcolor') || '';
      const originalColor = node.style.color || node.getAttribute('color') || '';
      const preservePair = node.tagName !== 'IMG' && hasReadableEmailColorPair(originalColor, originalBackground);
      const preserveButtonFill = !preservePair && node.tagName !== 'IMG' &&
        hasExplicitButtonOnBackground(node, originalBackground);
      const preserveButtonLabel = !preservePair && node.tagName !== 'IMG' &&
        hasButtonLabelColors(node, originalColor, originalBackground);
      const preserveInheritedColor = !!inheritedColoredBackground && !!originalColor &&
        hasReadableEmailColorPair(originalColor, inheritedColoredBackground, inheritedContrast);
      const background = node.tagName === 'IMG' ? '' : darkEmailSurfaceColor(originalBackground);
      const backgroundPriority = node.style.getPropertyPriority('background-color');
      const colorPriority = node.style.getPropertyPriority('color');
      node.style.removeProperty('color');
      node.style.removeProperty('background-color');
      node.style.removeProperty('background');
      if (preservePair) {
        node.style.setProperty('background-color', originalBackground, backgroundPriority);
        node.style.setProperty('color', originalColor, colorPriority);
        childColoredBackground = originalBackground;
        childContrast = 4.5;
        childSurface = originalBackground;
      } else if (preserveButtonFill || preserveButtonLabel) {
        node.style.setProperty('background-color', originalBackground, backgroundPriority);
        if (preserveButtonLabel) node.style.setProperty('color', originalColor, colorPriority);
        childColoredBackground = originalBackground;
        childContrast = 3;
        childSurface = originalBackground;
      } else if (background) {
        node.style.setProperty('background-color', background, backgroundPriority);
        childColoredBackground = '';
        childSurface = background;
      } else if (preserveInheritedColor) {
        node.style.setProperty('color', originalColor, colorPriority);
      }
      if (!preservePair && !preserveButtonLabel && !preserveInheritedColor) {
        const adaptedColor = adaptEmailTextColor(originalColor, childSurface);
        if (adaptedColor) node.style.setProperty('color', adaptedColor, colorPriority);
      }
      if (node.tagName === 'A' && childColoredBackground) {
        node.setAttribute('data-email-colored-surface-link', '');
      }
    }
    
    // Remove color attributes
    node.removeAttribute('bgcolor');
    node.removeAttribute('color');
    
    // Process all child elements recursively
    Array.from(node.children).forEach(child => processNode(child as HTMLElement, childColoredBackground, childContrast, childSurface));
  };
  
  Array.from(tempDiv.children).forEach(node => processNode(node as HTMLElement));
  
  // Adapt colored stylesheet text against the default dark surface. Rules do
  // not expose their eventual background here, so neutral and unsupported
  // colors continue to inherit the message's default text color.
  const styleTags = tempDiv.querySelectorAll('style');
  styleTags.forEach(styleTag => {
    styleTag.textContent = styleTag.textContent?.replace(
      /(^|[;{])\s*(color|background(?:-color)?)\s*:\s*([^;}]*);?/gi,
      (_match, prefix: string, property: string, value: string) => {
        if (property.toLowerCase() !== 'color') return prefix;
        const important = /\s*!important\s*$/i.test(value);
        const color = adaptEmailTextColor(value.replace(/\s*!important\s*$/i, '').trim(), darkBackground);
        return color ? `${prefix}color:${color}${important ? ' !important' : ''};` : prefix;
      }
    ) ?? null;
  });
  
  return tempDiv.innerHTML;
}

export interface SplitQuotedEmailContentResult {
  visibleHtml: string;
  quotedHtml: string;
  hasQuotedContent: boolean;
}

const quotedClassFragments = [
  'gmail_attr',
  'gmail_extra',
  'gmail_quote',
  'protonmail_quote',
  'yahoo_quoted',
];

const quotedIdFragments = [
  'divrplyfwdmsg',
  'replyforward',
];

const inlineBoundaryTags = new Set([
  'A',
  'ABBR',
  'B',
  'CITE',
  'CODE',
  'EM',
  'FONT',
  'I',
  'LABEL',
  'SMALL',
  'SPAN',
  'STRONG',
  'SUB',
  'SUP',
  'U',
]);

const quoteHeaderPatterns = [
  /^on\s.+wrote:?$/i,
  /^-+\s*original message\s*-+$/i,
  /^begin forwarded message:?$/i,
  /^forwarded message:?$/i,
];

const normalizeNodeText = (text: string): string => text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

const isQuoteHeaderText = (text: string): boolean => {
  const normalized = normalizeNodeText(text);
  if (!normalized) return false;
  return quoteHeaderPatterns.some(pattern => pattern.test(normalized));
};

const hasQuotedMarkerClass = (element: Element): boolean => {
  const className = typeof element.className === 'string' ? element.className.toLowerCase() : '';
  if (className && quotedClassFragments.some(fragment => className.includes(fragment))) return true;

  const id = element.id?.toLowerCase() ?? '';
  return !!id && quotedIdFragments.some(fragment => id.includes(fragment));
};

const isOutlookReplyHeader = (element: Element): boolean => {
  const text = normalizeNodeText(element.textContent || '');
  if (!/^from:\s+/i.test(text)) return false;
  return /(sent|date):\s+/i.test(text) && /(to|subject):\s+/i.test(text);
};

const isQuotedBoundaryElement = (element: Element): boolean => {
  if (hasQuotedMarkerClass(element)) return true;

  if (element instanceof HTMLElement && isQuoteHeaderText(element.innerText || element.textContent || '')) {
    return true;
  }

  if (element.tagName === 'BLOCKQUOTE') {
    const type = element.getAttribute('type')?.toLowerCase();
    if (type === 'cite' || element.hasAttribute('cite')) return true;
  }

  return isOutlookReplyHeader(element);
};

const getPromotedBoundaryNode = (node: Node, root: HTMLElement): Node => {
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement;
    if (!parent) return node;
    return getPromotedBoundaryNode(parent, root);
  }

  if (!(node instanceof Element)) return node;

  let current: Node = node;
  while (
    current instanceof Element &&
    current.parentElement &&
    current.parentElement !== root &&
    inlineBoundaryTags.has(current.tagName)
  ) {
    current = current.parentElement;
  }

  return current;
};

const findQuotedContentBoundary = (root: HTMLElement): Node | null => {
  const nodeQueue: Node[] = Array.from(root.childNodes);

  while (nodeQueue.length > 0) {
    const node = nodeQueue.shift();
    if (!node) continue;

    if (node.nodeType === Node.TEXT_NODE) {
      if (isQuoteHeaderText(node.textContent || '')) {
        return getPromotedBoundaryNode(node, root);
      }
      continue;
    }

    if (!(node instanceof Element)) continue;

    if (isQuotedBoundaryElement(node)) {
      return getPromotedBoundaryNode(node, root);
    }

    nodeQueue.unshift(...Array.from(node.childNodes));
  }

  return null;
};

const nodeContainsBoundary = (node: Node, boundary: Node): boolean => {
  if (node === boundary) return true;
  return node instanceof Element || node instanceof DocumentFragment ? node.contains(boundary) : false;
};

const isRenderableNode = (node: Node | null): boolean => {
  if (!node) return false;
  if (node.nodeType === Node.TEXT_NODE) return !!node.textContent?.trim();
  if (!(node instanceof Element)) return false;
  return node.childNodes.length > 0 || !!node.textContent?.trim() || !!node.querySelector('img, table, hr, br');
};

const splitNodeAtBoundary = (node: Node, boundary: Node): { visibleNode: Node | null; quotedNode: Node | null } => {
  if (node === boundary) {
    return { visibleNode: null, quotedNode: node.cloneNode(true) };
  }

  if (!nodeContainsBoundary(node, boundary)) {
    return { visibleNode: node.cloneNode(true), quotedNode: null };
  }

  if (!(node instanceof Element)) {
    return { visibleNode: null, quotedNode: node.cloneNode(true) };
  }

  const visibleClone = node.cloneNode(false);
  const quotedClone = node.cloneNode(false);
  let boundaryReached = false;

  Array.from(node.childNodes).forEach(child => {
    if (boundaryReached) {
      quotedClone.appendChild(child.cloneNode(true));
      return;
    }

    if (!nodeContainsBoundary(child, boundary)) {
      visibleClone.appendChild(child.cloneNode(true));
      return;
    }

    const splitChild = splitNodeAtBoundary(child, boundary);
    if (isRenderableNode(splitChild.visibleNode)) {
      visibleClone.appendChild(splitChild.visibleNode!);
    }
    if (isRenderableNode(splitChild.quotedNode)) {
      quotedClone.appendChild(splitChild.quotedNode!);
    }
    boundaryReached = true;
  });

  return {
    visibleNode: isRenderableNode(visibleClone) ? visibleClone : null,
    quotedNode: isRenderableNode(quotedClone) ? quotedClone : null,
  };
};

const serializeNodesToHtml = (nodes: Node[]): string => {
  const container = document.implementation.createHTMLDocument('').createElement('div');
  nodes.forEach(node => container.appendChild(node));
  return container.innerHTML;
};

export const splitQuotedEmailContent = (htmlContent: string): SplitQuotedEmailContentResult => {
  if (!htmlContent) {
    return {
      visibleHtml: '',
      quotedHtml: '',
      hasQuotedContent: false,
    };
  }

  const container = document.implementation.createHTMLDocument('').createElement('div');
  container.innerHTML = htmlContent;

  const boundary = findQuotedContentBoundary(container);
  if (!boundary) {
    return {
      visibleHtml: htmlContent,
      quotedHtml: '',
      hasQuotedContent: false,
    };
  }

  const visibleNodes: Node[] = [];
  const quotedNodes: Node[] = [];
  let boundaryReached = false;

  Array.from(container.childNodes).forEach(child => {
    if (boundaryReached) {
      quotedNodes.push(child.cloneNode(true));
      return;
    }

    if (!nodeContainsBoundary(child, boundary)) {
      visibleNodes.push(child.cloneNode(true));
      return;
    }

    const splitChild = splitNodeAtBoundary(child, boundary);
    if (isRenderableNode(splitChild.visibleNode)) visibleNodes.push(splitChild.visibleNode!);
    if (isRenderableNode(splitChild.quotedNode)) quotedNodes.push(splitChild.quotedNode!);
    boundaryReached = true;
  });

  const visibleHtml = serializeNodesToHtml(visibleNodes).trim();
  const quotedHtml = serializeNodesToHtml(quotedNodes).trim();

  if (!quotedHtml) {
    return {
      visibleHtml: htmlContent,
      quotedHtml: '',
      hasQuotedContent: false,
    };
  }

  return {
    visibleHtml,
    quotedHtml,
    hasQuotedContent: true,
  };
};

// Helper function to extract HTML content from a Gmail message or message part
export const extractHtmlContent = (item: GMessage | gmail_v1.Schema$MessagePart): string => {
  const payload = (item as GMessage).payload ? (item as GMessage).payload : (item as gmail_v1.Schema$MessagePart);
  // Check if the payload has a simple body
  if (payload && payload.body && payload.body.data) {
    return sanitizeHtmlContent(decodeBase64(payload.body.data));
  }
  // Check for multipart content
  if (payload && payload.parts) {
    // First try to find HTML part
    const htmlPart = payload.parts.find((part: gmail_v1.Schema$MessagePart) => part.mimeType === 'text/html' && part.body && part.body.data);
    if (htmlPart && htmlPart.body && htmlPart.body.data) {
      return sanitizeHtmlContent(decodeBase64(htmlPart.body.data));
    }
    // If no HTML, try to find plain text part
    const textPart = payload.parts.find((part: gmail_v1.Schema$MessagePart) => part.mimeType === 'text/plain' && part.body && part.body.data);
    if (textPart && textPart.body && textPart.body.data) {
      const plainText = decodeBase64(textPart.body.data);
      // Convert plain text to HTML with line breaks
      return plainText.replace(/\n/g, '<br/>');
    }
    // Check for nested multipart content
    for (const part of payload.parts) {
      if (part.parts) {
        const nestedContent = extractHtmlContent(part);
        if (nestedContent) return nestedContent;
      }
    }
  }
  return '';
}

// Find and extract inline attachments (images) from email parts
export interface InlineAttachment {
  contentId: string;
  data?: string;  // Base64 data if available
  attachmentId?: string;  // ID to fetch data if not immediately available
  messageId?: string;  // Message ID needed to fetch the attachment
  mimeType: string;
}

export const extractInlineAttachments = (emailId: string, email: gmail_v1.Schema$MessagePart): Record<string, InlineAttachment> => {
  const attachments: Record<string, InlineAttachment> = {};
  const processEmailPart = (part: gmail_v1.Schema$MessagePart) => {
    // Look for parts with content IDs (typically inline images)
    const contentIdHeader = (part.headers || []).find((h: gmail_v1.Schema$MessagePartHeader) =>
      h.name && (h.name.toLowerCase() === 'content-id' || h.name.toLowerCase() === 'x-attachment-id')
    );
    const contentDisposition = (part.headers || []).find((h: gmail_v1.Schema$MessagePartHeader) =>
      h.name && h.name.toLowerCase() === 'content-disposition'
    );
    const isInline = contentDisposition && typeof contentDisposition.value === 'string' &&
      contentDisposition.value.toLowerCase().includes('inline');
    // If we have a content ID, this might be an inline attachment
    if (contentIdHeader && (isInline || (typeof part.mimeType === 'string' && part.mimeType.startsWith('image/')))) {
      const contentId = (contentIdHeader.value || '').replace(/[<>]/g, '');
      const attachment: InlineAttachment = {
        contentId: contentId,
        mimeType: part.mimeType || 'application/octet-stream'
      };
      // If data is available immediately, use it
      if (part.body?.data) {
        attachment.data = part.body.data;
      } else if (part.body?.attachmentId) {
        attachment.attachmentId = part.body.attachmentId;
        attachment.messageId = emailId;
      }
      attachments[contentId] = attachment;
      // For Content-IDs like "image001.jpg@01DB4F99.B8666330", also store with just "image001.jpg"
      const filenamePart = contentId.split('@')[0];
      if (filenamePart && filenamePart !== contentId) {
        attachments[filenamePart] = attachment;
      }
    }
    // Recursively check nested parts
    if (part.parts) {
      part.parts.forEach(processEmailPart);
    }
  };
  processEmailPart(email);
  return attachments;
};

// Replace CID references in HTML with actual base64 data
export const replaceInlineAttachments = async (
  html: string, 
  attachments: Record<string, InlineAttachment>,
  fetchAttachmentData?: (messageId: string, attachmentId: string) => Promise<string | undefined>
): Promise<string> => {
  if (!html || Object.keys(attachments).length === 0) return html;
  
  let result = html;
  
  // Get a list of all CID references in the HTML
  const cidRefs = html.match(/src=["'](?:cid:)?([^"']+)["']/gi) || [];
  const cidKeys = cidRefs.map(ref => {
    // Extract the CID from the src attribute
    const match = ref.match(/src=["'](?:cid:)?([^"']+)["']/i);
    return match ? match[1] : null;
  }).filter(Boolean) as string[];
  
  // Process each inline attachment
  for (const [contentId, attachment] of Object.entries(attachments)) {
    // Skip if this contentId is not referenced in the HTML
    const isReferenced = cidKeys.some(key => 
      key === contentId || 
      key === `cid:${contentId}` || 
      (contentId.includes('@') && key === contentId.split('@')[0]) ||
      key === contentId.split('.')[0]  // Without extension
    );
    
    if (!isReferenced) continue;
    
    let base64Data = attachment.data;
    
    // If data is not available and we need to fetch it
    if (!base64Data && attachment.attachmentId && attachment.messageId && fetchAttachmentData) {
      try {
        base64Data = await fetchAttachmentData(attachment.messageId, attachment.attachmentId);
        // Update the attachment with the fetched data
        attachment.data = base64Data;
      } catch (error) {
        console.error(`Failed to fetch attachment data for ${contentId}:`, error);
        continue;
      }
    }
    
    // If we still don't have data, skip this attachment
    if (!base64Data) continue;
    
    // Match different possible CID reference formats
    const patterns = [
      // Standard cid: format
      new RegExp(`src=["']cid:${contentId}["']`, 'gi'),
      // Without cid: prefix
      new RegExp(`src=["']${contentId}["']`, 'gi'),
    ];
    
    // For image001.jpg@domain format, also try to match just the image001.jpg part
    if (contentId.includes('@')) {
      const filenamePart = contentId.split('@')[0];
      patterns.push(
        new RegExp(`src=["']cid:${filenamePart}["']`, 'gi'),
        new RegExp(`src=["']${filenamePart}["']`, 'gi')
      );
    }
    
    const mimeType = attachment.mimeType || guessMimeType(base64Data);
    const dataUrl = `src="data:${mimeType};base64,${base64Data}"`;
    
    // Apply all patterns
    patterns.forEach(regex => {
      result = result.replace(regex, dataUrl);
    });
    
    // Also check for filename without extension (e.g., "image001" instead of "image001.jpg")
    const filenameWithoutExt = contentId.split('.')[0];
    if (filenameWithoutExt && filenameWithoutExt !== contentId) {
      const filenameRegex = new RegExp(`src=["']cid:${filenameWithoutExt}["']`, 'gi');
      result = result.replace(filenameRegex, dataUrl);
    }
  }
  
  // Debug console log to show if there are any remaining cid: references
  const remainingCids = result.match(/src=["']cid:[^"']+["']/gi);
  if (remainingCids && remainingCids.length > 0) {
    // console.log('Remaining unresolved CID references:', remainingCids);
    // console.log('Available content IDs:', Object.keys(attachments));
  }
  
  return result;
};

// Helper to guess MIME type from base64 data
const guessMimeType = (base64Data: string): string => {
  // Look at the first few characters to determine file type
  const firstChars = decodeBase64BinaryString(base64Data).substring(0, 12);
  
  // Check for common image file signatures
  if (firstChars.startsWith('\xFF\xD8')) return 'image/jpeg';
  if (firstChars.startsWith('\x89PNG\r\n\x1A\n')) return 'image/png'; 
  if (firstChars.startsWith('GIF87a') || firstChars.startsWith('GIF89a')) return 'image/gif';
  if (firstChars.startsWith('RIFF') && firstChars.substring(8, 12) === 'WEBP') return 'image/webp';
  
  // Default to generic binary data
  return 'application/octet-stream';
};

const isEmbeddedImagePart = (part: gmail_v1.Schema$MessagePart): boolean => {
  if (!part.mimeType?.startsWith('image/')) return false;

  const headers = part.headers || [];
  const contentDisposition = headers.find(header => header.name?.toLowerCase() === 'content-disposition')?.value?.toLowerCase() ?? '';
  const hasContentId = headers.some(header => {
    const name = header.name?.toLowerCase();
    return name === 'content-id' || name === 'x-attachment-id';
  });

  return contentDisposition.includes('inline') || hasContentId;
};

// Helper to check if an email has attachments
export const hasAttachments = (message: GMessage): boolean => {
  // Check if there's a label that indicates attachments
  if ((message.labelIds || []).includes('HAS_ATTACHMENT')) {
    return true;
  }
  // If no label, check the payload structure
  const payload = message.payload;
  // Function to recursively check parts for attachments
  const checkPartsForAttachments = (parts?: gmail_v1.Schema$MessagePart[]): boolean => {
    if (!parts || !Array.isArray(parts)) return false;
    for (const part of parts) {
      // Check if this part is an attachment (has filename and not inline)
      if (part.filename && part.filename.length > 0) {
        if (!isEmbeddedImagePart(part)) {
          return true;
        }
      }
      // Recursively check nested parts
      if (part.parts && checkPartsForAttachments(part.parts)) {
        return true;
      }
    }
    return false;
  };
  if (payload && payload.parts) {
    return checkPartsForAttachments(payload.parts);
  }
  // No parts to check
  return false;
};

// Extract attachment information from email payload
export interface Attachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  attachmentId?: string;
  data?: string; // Base64 encoded data
}

export const extractAttachments = (emailPayload: gmail_v1.Schema$MessagePart): Attachment[] => {
  const attachments: Attachment[] = [];
  
  const processEmailPart = (part: gmail_v1.Schema$MessagePart, partId: string = '') => {
    // Skip parts with no bodies
    if (!part) return;
    
    // Check if this part has a filename (typical for attachments)
    if (part.filename && part.filename.length > 0) {
      if (!isEmbeddedImagePart(part)) {
        const attachment: Attachment = {
          id: partId || part.partId || `attachment-${attachments.length + 1}`,
          filename: part.filename,
          mimeType: part.mimeType || 'application/octet-stream',
          size: part.body?.size || 0,
          attachmentId: part.body?.attachmentId ?? undefined
        };
        // If small attachment data is already in the response, include it
        if (part.body?.data) {
          attachment.data = part.body.data;
        }
        attachments.push(attachment);
      }
    }
    
    // Recursively process nested parts
    if (part.parts && Array.isArray(part.parts)) {
      part.parts.forEach((nestedPart: gmail_v1.Schema$MessagePart, index: number) => {
        const nestedPartId = partId ? `${partId}.${index + 1}` : `${index + 1}`;
        processEmailPart(nestedPart, nestedPartId);
      });
    }
  };
  
  // Start processing from the top level
  processEmailPart(emailPayload);
  
  return attachments;
};

// Convert attachment size to human-readable format
export const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '0 Bytes';
  
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

// No longer needed: parseEmailData. Use gmail_Message directly throughout the app.
