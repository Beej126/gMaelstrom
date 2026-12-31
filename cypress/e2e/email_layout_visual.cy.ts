import { renderEmailHtml } from '../../src/helpers/renderEmailHtml.ts';
import { processEmailContentForDarkMode, sanitizeHtmlContent, splitQuotedEmailContent, extractHtmlContent, replaceInlineAttachments } from '../../src/helpers/emailParser';

describe('email layout visual comparison', { baseUrl: null }, () => {
  it('preserves sender layout without restyling the surrounding app', () => {
    cy.viewport(1600, 700);
    cy.visit('cypress/fixtures/email-layout.html');
    cy.readFile('src/ThreadDetail.module.scss').then(css => {
      cy.document().then(doc => {
        const style = doc.createElement('style');
        style.textContent = css;
        doc.head.appendChild(style);
        const template = doc.getElementById('message');
        const message = template.innerHTML;
        renderEmailHtml(doc.getElementById('rendered'), message);
        renderEmailHtml(doc.getElementById('dark'), message, true);
        const digest = doc.createElement('div');
        digest.id = 'digest';
        digest.style.setProperty('--email-link-color', 'rgb(66, 165, 245)');
        doc.querySelector('.dark').appendChild(digest);
        renderEmailHtml(digest, `<p><a href="#">A community headline with a long descriptive title and details about this post</a></p><p><a href="#">The linked description has enough text to represent a typical digest entry and its surrounding information.</a> <a href="#">Read More</a></p>`, true);
        const ordinary = doc.createElement('div');
        ordinary.id = 'ordinary';
        ordinary.style.setProperty('--email-link-color', 'rgb(66, 165, 245)');
        doc.querySelector('.dark').appendChild(ordinary);
        renderEmailHtml(ordinary, '<p>A normal message with <a href="#">one link</a>.</p>', true);
        const imageMarkup = '<style>.product-image { mix-blend-mode: multiply; }</style><img class="product-image" alt="Product" src="data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="80" height="60"%3E%3Crect width="80" height="60" fill="white"/%3E%3Ccircle cx="40" cy="30" r="20" fill="green"/%3E%3C/svg%3E">';
        for (const [id, dark] of [['image-dark', true], ['image-light', false]]) {
          const imageHost = doc.createElement('div');
          imageHost.id = id;
          doc.querySelector('.dark').appendChild(imageHost);
          renderEmailHtml(imageHost, imageMarkup, dark);
        }
        renderEmailHtml(doc.getElementById('isolated'), '<style>div, td { color: black !important; background: black !important; }</style><div>Message content</div>');
      });
    });
    cy.get('#reference > table').then(reference => {
      cy.get('#rendered').shadow().find('table').first().then(rendered => {
        const ref = reference[0];
        const actual = rendered[0];
        expect(actual.getBoundingClientRect().width).to.be.closeTo(ref.getBoundingClientRect().width, 1);
        expect(actual.getBoundingClientRect().height).to.be.closeTo(ref.getBoundingClientRect().height, 1);
        const refCell = ref.querySelector('td');
        const actualCell = actual.querySelector('td');
        for (const property of ['paddingTop', 'paddingBottom', 'lineHeight', 'borderBottomWidth']) {
          expect(getComputedStyle(actualCell)[property], property).to.equal(getComputedStyle(refCell)[property]);
        }
      });
    });
    cy.get('#app-text').should('have.css', 'color', 'rgb(238, 238, 238)');
    cy.get('#isolated').shadow().find('div').should('have.css', 'color', 'rgb(0, 0, 0)');
    cy.get('#digest').shadow().find('a').first().should('have.css', 'color', 'rgb(238, 238, 238)');
    cy.get('#digest').shadow().find('a').last().should('have.css', 'color', 'rgb(66, 165, 245)');
    cy.get('#ordinary').shadow().find('a').should('have.css', 'color', 'rgb(66, 165, 245)');
    cy.get('#image-dark').shadow().find('img').should('have.css', 'mix-blend-mode', 'normal');
    cy.get('#image-light').shadow().find('img').should('have.css', 'mix-blend-mode', 'multiply');
    cy.screenshot('email-layout-comparison', { capture: 'viewport' });
  });
  it('keeps neutral card surfaces distinct in dark mode', () => {
    cy.viewport(1200, 700);
    cy.visit('cypress/fixtures/email-layout.html');
    cy.document().then(doc => {
      const host = doc.querySelector('#dark');
      const html = `<div id="gutter" style="background:#eaeaea;padding:12px">
        <div id="card" style="background-color:#fff;padding:12px;border-radius:4px">Return request confirmed</div>
        <div id="attribute-card" bgcolor="#ffffff" style="padding:12px">Drop off by Monday</div>
        <div id="accent" style="background:#ffd916">Action</div>
      </div>`;
      renderEmailHtml(host, processEmailContentForDarkMode(html, true), true);
    });
    cy.get('#dark').shadow().find('#gutter').should('have.css', 'background-color', 'rgb(62, 62, 62)');
    cy.get('#dark').shadow().find('#card').should('have.css', 'background-color', 'rgb(41, 41, 41)');
    cy.get('#dark').shadow().find('#attribute-card').should('have.css', 'background-color', 'rgb(41, 41, 41)');
    cy.get('#dark').shadow().find('#accent').should('have.css', 'background-color', 'rgba(0, 0, 0, 0)');
    cy.screenshot('email-dark-surfaces', { capture: 'viewport' });
  });

  it('preserves readable colored text and background pairs in dark mode', () => {
    cy.visit('cypress/fixtures/email-layout.html');
    cy.document().then(doc => {
      const html = `<a id="button" style="display:block;background-color:#1b8751;color:#fff;padding:8px 16px;border-radius:40px;text-align:center">View post</a>
        <div id="low-contrast" style="background-color:#1b8751;color:#258d58">Low contrast</div>
        <div id="neutral" style="background-color:#fff;color:#000">Neutral surface</div>
        <div id="transparent" style="background-color:rgba(27,135,81,0.5);color:#fff">Transparent fill</div>`;
      renderEmailHtml(doc.querySelector('#dark'), processEmailContentForDarkMode(html, true), true);
      renderEmailHtml(doc.querySelector('#rendered'), processEmailContentForDarkMode(html, false), false);
    });
    cy.get('#dark').shadow().find('#button').should('have.css', 'background-color', 'rgb(27, 135, 81)');
    cy.get('#dark').shadow().find('#button').should('have.css', 'color', 'rgb(255, 255, 255)');
    cy.get('#dark').shadow().find('#low-contrast').should('have.css', 'background-color', 'rgba(0, 0, 0, 0)');
    cy.get('#dark').shadow().find('#neutral').should('have.css', 'background-color', 'rgb(41, 41, 41)');
    cy.get('#dark').shadow().find('#neutral').should('have.css', 'color', 'rgb(238, 238, 238)');
    cy.get('#dark').shadow().find('#transparent').should('have.css', 'background-color', 'rgba(0, 0, 0, 0)');
    cy.get('#rendered').shadow().find('#button').should('have.css', 'background-color', 'rgb(27, 135, 81)');
    cy.screenshot('email-button-contrast', { capture: 'viewport' });
  });

  it('preserves icon colors in dark and light mode', () => {
    cy.visit('cypress/fixtures/email-layout.html');
    cy.document().then(doc => {
      const image = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%2232%22%20height=%2232%22%3E%3Cpath%20fill=%22%231c304b%22%20d=%22M2%202h28v28H2z%22/%3E%3C/svg%3E';
      const html = `<img alt="Reaction icon" width="32" height="32" src="${image}"><img class="content-icon" alt="Large Expense" width="46" height="46" src="${image}"><img alt="Subreddit Icon" width="32" height="32" src="${image}">`;
      renderEmailHtml(doc.querySelector('#dark'), html, true);
      renderEmailHtml(doc.querySelector('#rendered'), html, false);
    });
    for (const host of ['#dark', '#rendered']) {
      cy.get(host).shadow().find('img').each(image => {
        cy.wrap(image).should('have.prop', 'naturalWidth', 32);
        cy.wrap(image).should('not.have.attr', 'data-email-action-icon');
        cy.wrap(image).should('have.css', 'filter', 'none');
      });
    }
    cy.screenshot('email-icon-colors', { capture: 'viewport' });
  });

  it('retains post images through email processing', () => {
    cy.visit('cypress/fixtures/email-layout.html');
    cy.document().then(doc => {
      const image = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22100%22%20height=%2260%22%3E%3Crect%20width=%22100%22%20height=%2260%22%20fill=%22green%22/%3E%3C/svg%3E';
      const html = `<table><tbody><tr><td><a href="https://example.com/post"><img src="${image}" alt="post image" width="100" style="max-width:100%;width:100%;display:block;aspect-ratio:16/9"></a></td></tr></tbody></table>`;
      const processed = splitQuotedEmailContent(processEmailContentForDarkMode(sanitizeHtmlContent(html), true));
      renderEmailHtml(doc.querySelector('#dark'), processed.visibleHtml, true);
    });
    cy.get('#dark').shadow().find('img[alt="post image"]').should('be.visible').and('have.prop', 'naturalWidth').and('be.greaterThan', 0);
  });

  it('keeps remote post images while replacing inline attachments', () => {
    cy.visit('cypress/fixtures/email-layout.html');
    const html = '<table><tr><td><img src="https://example.com/post.webp" alt="post image"><img src="cid:embedded.png" alt="inline image"></td></tr></table>';
    const encoded = btoa(html).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const payload = { mimeType: 'multipart/alternative', parts: [
      { mimeType: 'text/plain', body: { data: btoa('Plain text') } },
      { mimeType: 'text/html', body: { data: encoded } },
    ] };
    const attachment = { contentId: 'embedded.png', mimeType: 'image/png', data: 'aW1hZ2U=' };
    cy.wrap(replaceInlineAttachments(extractHtmlContent(payload), { 'embedded.png': attachment })).then(result => {
      const processed = splitQuotedEmailContent(processEmailContentForDarkMode(result, true));
      cy.document().then(doc => renderEmailHtml(doc.querySelector('#dark'), processed.visibleHtml, true));
    });
    cy.get('#dark').shadow().find('img[alt="post image"]').should('have.attr', 'src', 'https://example.com/post.webp');
    cy.get('#dark').shadow().find('img[alt="inline image"]').should('have.attr', 'src', 'data:image/png;base64,aW1hZ2U=');
  });

  it('does not request remote images while preparing the message', () => {
    cy.intercept('https://example.com/prepare-test.png', { statusCode: 200, body: '' }).as('preparationImage');
    cy.visit('cypress/fixtures/email-layout.html');
    cy.window().then(win => {
      const html = '<div><img src="https://example.com/prepare-test.png"><blockquote type="cite">Old reply</blockquote></div>';
      const processed = splitQuotedEmailContent(processEmailContentForDarkMode(html, true));
      expect(processed.visibleHtml).to.contain('prepare-test.png');
      expect(processed.hasQuotedContent).to.equal(true);
    });
    cy.wait(300);
    cy.get('@preparationImage.all').should('have.length', 0);
  });

  it('preserves small fixed-size avatars inside auto-sized table cells', () => {
    cy.visit('cypress/fixtures/email-layout.html');
    cy.document().then(doc => {
      const image = 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%2232%22%20height=%2232%22%3E%3Crect%20width=%2232%22%20height=%2232%22%20fill=%22green%22/%3E%3C/svg%3E';
      const html = `<table width="100%" style="width:100%;border-collapse:collapse"><tr><td><table style="max-width:100%;overflow:hidden"><tr><td><img alt="avatar" width="40" style="width:40px" src="${image}"></td></tr></table></td><td style="width:100%">Publisher</td></tr></table><img alt="large photo" width="600" style="width:600px" src="${image}">`;
      renderEmailHtml(doc.querySelector('#dark'), html, true);
    });
    cy.get('#dark').shadow().find('img[alt="avatar"]').should('have.prop', 'naturalWidth', 32).and('have.css', 'width', '40px').and('have.css', 'height', '40px');
    cy.get('#dark').shadow().find('img[alt="large photo"]').should('have.css', 'max-width', '100%');
  });

});
