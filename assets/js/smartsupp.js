"use strict";

/**
 * Smartsupp Live Chat loader (externalized so strict CSP can keep
 * script-src free of 'unsafe-inline').
 * Note: Smartsupp does not publish SRI hashes for its dynamic loader.js.
 */
(function (w, d) {
    w._smartsupp = w._smartsupp || {};
    w._smartsupp.key = '012a90abeba30c14b7b334c172593a46c8f35525';

    if (w.smartsupp) return;

    const smartsupp = function () {
        smartsupp._.push(arguments);
    };
    smartsupp._ = [];
    w.smartsupp = smartsupp;

    const firstScript = d.getElementsByTagName('script')[0];
    const loader = d.createElement('script');
    loader.type = 'text/javascript';
    loader.charset = 'utf-8';
    loader.async = true;
    loader.src = 'https://www.smartsuppchat.com/loader.js?';

    if (firstScript && firstScript.parentNode) {
        firstScript.parentNode.insertBefore(loader, firstScript);
    } else if (d.head) {
        d.head.appendChild(loader);
    }
})(window, document);

