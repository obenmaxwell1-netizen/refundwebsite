"use strict";

(function () {
    const { db, formatDate, notify } = window.TBF;
    const ALLOWED_POLICY_SLUGS = new Set([
        'company-policy',
        'privacy-policy',
        'terms-of-service',
        'cookie-policy'
    ]);

    function el(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    }

    // Contact form -> Supabase public.contact_messages
    const contactForm = document.getElementById('contactForm');
    if (contactForm) {
        const statusBox = document.getElementById('contactStatus');
        const showStatus = (type, msg) => {
            statusBox.className = `tbf-status-box show is-${type}`;
            statusBox.textContent = String(msg || '');
        };

        contactForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const fullName = String(document.getElementById('contactName').value || '').trim();
            const email = String(document.getElementById('contactEmail').value || '').trim().toLowerCase();
            const subject = String(document.getElementById('contactSubject').value || '').trim();
            const message = String(document.getElementById('contactMessage').value || '').trim();
            const btn = document.getElementById('contactSubmit');

            if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !subject || !message) {
                showStatus('error', 'Please fill in all fields with valid information.');
                return;
            }

            btn.disabled = true;
            btn.textContent = 'Sending...';
            try {
                await db.insert(
                    'contact_messages',
                    { full_name: fullName, email, subject, message },
                    { returnRow: false }
                );
                contactForm.reset();
                showStatus('success', 'Thank you! Your message has been received.');
                notify('success', 'Message sent successfully.');
            } catch (err) {
                showStatus('error', err.message || 'Could not send message. Please try again.');
            } finally {
                btn.disabled = false;
                btn.textContent = 'Send Message';
            }
        });
    }

    // Branches directory -> Supabase public.branches
    const branchesGrid = document.getElementById('branchesGrid');
    if (branchesGrid) {
        (async () => {
            try {
                const rows = await db.select('branches', 'is_active=eq.true&order=name.asc', false);
                if (!rows || !rows.length) {
                    const col = el('div', 'col-12');
                    col.appendChild(el('div', 'tbf-panel tbf-empty-state', 'No branches listed yet.'));
                    branchesGrid.replaceChildren(col);
                    return;
                }
                const frag = document.createDocumentFragment();
                rows.forEach((b) => {
                    const col = el('div', 'col-md-6 col-lg-4');
                    const card = el('div', 'tbf-branch-card');
                    card.appendChild(el('h5', 'mb-2', b.name));
                    card.appendChild(el('p', 'text-muted small mb-2', b.address));
                    if (b.city || b.country) {
                        card.appendChild(el('p', 'small mb-1', [b.city, b.country].filter(Boolean).join(', ')));
                    }
                    if (b.phone) {
                        const phoneClean = String(b.phone).replace(/[^\d+]/g, '');
                        const phoneP = el('p', 'small mb-1');
                        phoneP.appendChild(document.createTextNode('Phone: '));
                        if (/^\+?\d{7,15}$/.test(phoneClean)) {
                            const link = el('a', 'text-decoration-none text-dark fw-semibold', b.phone);
                            link.setAttribute('href', `tel:${phoneClean}`);
                            phoneP.appendChild(link);
                        } else {
                            phoneP.appendChild(document.createTextNode(String(b.phone)));
                        }
                        card.appendChild(phoneP);
                    }
                    if (b.email) {
                        card.appendChild(el('p', 'small mb-1', `Email: ${b.email}`));
                    }
                    if (b.routing_code) {
                        card.appendChild(el('p', 'small fw-semibold text--base mb-0', `Routing Code: ${b.routing_code}`));
                    }
                    col.appendChild(card);
                    frag.appendChild(col);
                });
                branchesGrid.replaceChildren(frag);
            } catch (err) {
                const col = el('div', 'col-12');
                col.appendChild(el('div', 'tbf-panel tbf-empty-state', err.message || 'Could not load branches.'));
                branchesGrid.replaceChildren(col);
            }
        })();
    }

    // Policy page -> Supabase public.policy_pages
    const policyBody = document.getElementById('policyBody');
    if (policyBody) {
        (async () => {
            const params = new URLSearchParams(window.location.search);
            const rawSlug = String(params.get('slug') || 'privacy-policy').trim().toLowerCase();
            const slug = ALLOWED_POLICY_SLUGS.has(rawSlug) ? rawSlug : 'privacy-policy';
            try {
                const rows = await db.select(
                    'policy_pages',
                    `slug=eq.${encodeURIComponent(slug)}&is_active=eq.true&limit=1`,
                    false
                );
                const page = rows && rows[0];
                if (!page) {
                    document.getElementById('policyTitle').textContent = 'Policy Not Found';
                    policyBody.textContent = 'The requested policy page could not be found.';
                    return;
                }
                document.title = `TrustBridge Finance Ltd - ${page.title}`;
                document.getElementById('policyTitle').textContent = page.title;
                policyBody.textContent = page.content;
                document.getElementById('policyUpdated').textContent = `Last updated: ${formatDate(page.updated_at)}`;
            } catch (err) {
                policyBody.textContent = err.message || 'Could not load policy content.';
            }
        })();
    }
})();

