"use strict";

(function ($) {
    const colors = {
        success: '#28c76f',
        error: '#eb2222',
        warning: '#ff9f43',
        info: '#1e9ff2'
    };

    const icons = {
        success: 'fas fa-check-circle',
        error: 'fas fa-times-circle',
        warning: 'fas fa-exclamation-triangle',
        info: 'fas fa-exclamation-circle'
    };

    const triggerToaster = (status, message) => {
        if (typeof iziToast === 'undefined' || !iziToast[status]) {
            return;
        }
        iziToast[status]({
            title: status.charAt(0).toUpperCase() + status.slice(1),
            message: message,
            position: 'topRight',
            backgroundColor: '#fff',
            icon: icons[status],
            iconColor: colors[status],
            progressBarColor: colors[status],
            titleSize: '1rem',
            messageSize: '1rem',
            titleColor: '#474747',
            messageColor: '#a2a2a2',
            transitionIn: 'bounceInLeft'
        });
    };

    function notify(status, message) {
        if (typeof message === 'string') {
            triggerToaster(status, message);
        } else {
            $.each(message, (i, val) => triggerToaster(status, val));
        }
    }

    window.notify = notify;

    // Show Dashboard button in header if user already has an active session
    if (window.TBF && window.TBF.auth) {
        window.TBF.auth.ensureSession().then((session) => {
            if (!session) return;
            const navRight = document.querySelector('.header .nav-right');
            if (!navRight) return;
            const dashBtn = document.createElement('a');
            dashBtn.className = 'btn btn-sm btn--base py-2 text-white';
            dashBtn.href = './dashboard.html';
            dashBtn.textContent = 'Dashboard';
            navRight.replaceChildren(dashBtn);
        });
    }

    // Lightbox init
    if ($.fn.lightcase) {
        $('a[data-rel^=lightcase]').lightcase();
    }

    // Testimonial slider
    if ($.fn.slick && $('.testimonial-slider').length) {
        $('.testimonial-slider').slick({
            autoplay: true,
            autoplaySpeed: 4000,
            dots: false,
            infinite: true,
            speed: 300,
            slidesToShow: 3,
            arrows: false,
            slidesToScroll: 1,
            responsive: [
                { breakpoint: 1200, settings: { slidesToShow: 3 } },
                { breakpoint: 992, settings: { slidesToShow: 2 } },
                { breakpoint: 768, settings: { slidesToShow: 1 } }
            ]
        });
    }

    // Partner brand slider
    if ($.fn.slick && $('.brand-slider').length) {
        $('.brand-slider').slick({
            autoplay: true,
            autoplaySpeed: 2000,
            dots: false,
            infinite: true,
            speed: 300,
            slidesToShow: 7,
            arrows: false,
            slidesToScroll: 1,
            responsive: [
                { breakpoint: 1200, settings: { slidesToShow: 6 } },
                { breakpoint: 992, settings: { slidesToShow: 5 } },
                { breakpoint: 768, settings: { slidesToShow: 4 } },
                { breakpoint: 576, settings: { slidesToShow: 3 } }
            ]
        });
    }

    // Newsletter form -> Supabase public.newsletter_subscribers
    const subscribeForm = $('#subscribeForm');
    subscribeForm.on('submit', async function (e) {
        e.preventDefault();
        const emailInput = subscribeForm.find('input[name="email"]');
        const submitBtn = subscribeForm.find('button[type="submit"]');
        const email = String(emailInput.val() || '').trim().toLowerCase();
        const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

        if (!validEmail) {
            notify('error', 'Please enter a valid email address.');
            submitBtn.prop('disabled', false);
            return;
        }

        submitBtn.prop('disabled', true);
        try {
            if (!window.TBF || !window.TBF.db) {
                throw new Error('Database client is unavailable.');
            }
            await window.TBF.db.insert('newsletter_subscribers', { email }, { returnRow: false });
            emailInput.val('');
            notify('success', 'Thank you for subscribing to TrustBridge Finance Ltd updates!');
        } catch (err) {
            const msg = String(err.message || '');
            if (err.status === 409 || /duplicate|unique/i.test(msg)) {
                notify('info', 'This email address is already subscribed.');
            } else {
                notify('error', msg || 'Subscription failed. Please try again.');
            }
        } finally {
            submitBtn.prop('disabled', false);
        }
    });

    // Plan Apply Now buttons: redirect signed-in users to dashboard, else show modal
    function bindPlanModal(btnSelector, modalSelector) {
        $(btnSelector).on('click', async (e) => {
            if (window.TBF && window.TBF.auth) {
                const session = await window.TBF.auth.ensureSession();
                if (session) {
                    window.location.href = './dashboard.html';
                    return;
                }
            }
            const modal = $(modalSelector);
            const data = e.currentTarget.dataset;
            if (data.minimum) {
                modal.find('.min-limit').text(`Minimum Amount ${data.minimum}`);
            }
            if (data.maximum) {
                modal.find('.max-limit').text(`Maximum Amount ${data.maximum}`);
            }
            modal.modal('show');
        });
    }

    bindPlanModal('.fdrBtn', '#fdrModal');
    bindPlanModal('.dpsBtn', '#dpsModal');
    bindPlanModal('.loanBtn', '#loanModal');

    // Prevent modal forms from navigating away
    $('#fdrModal form, #dpsModal form, #loanModal form').on('submit', function (e) {
        e.preventDefault();
    });

    // Friendly notice for optional placeholders (e.g., promo video / social URLs)
    $('[data-local-preview]').on('click', function (e) {
        e.preventDefault();
        const pageLabel = $(this).attr('data-local-preview') || 'This item';
        notify('info', `${pageLabel} link is not configured yet.`);
    });

    // Language switcher UI
    $('.language_switcher > .language_switcher__caption').on('click', function () {
        $(this).parent().toggleClass('open');
    });

    $(document).on('keyup', function (evt) {
        if ((evt.keyCode || evt.which) === 27) {
            $('.language_switcher').removeClass('open');
        }
    });

    $(document).on('click', function (evt) {
        if ($(evt.target).closest('.language_switcher > .language_switcher__caption').length === 0) {
            $('.language_switcher').removeClass('open');
        }
    });

    // Cookies banner dismiss (local UI only)
    setTimeout(function () {
        $('.cookies-card').removeClass('hide');
    }, 2000);

    $('.policy').on('click', function () {
        $('.cookies-card').addClass('d-none');
    });

    // Filter toggle
    $('.showFilterBtn').on('click', function () {
        $('.responsive-filter-card').slideToggle();
    });

    // Safe label/input pairing
    const inputElements = $('[type=text],[type=password],select,textarea');
    $.each(inputElements, function () {
        const element = $(this);
        const name = element.attr('name');
        if (name) {
            element.closest('.form-group').find('label').attr('for', name);
            element.attr('id', name);
        }
    });

    $.each($('input, select, textarea'), function () {
        const element = this;
        const elementType = $(element);
        if (elementType.attr('type') !== 'checkbox' && element.hasAttribute('required')) {
            elementType.closest('.form-group').find('label').addClass('required');
        }
    });

    // Responsive table data-label attributes
    Array.from(document.querySelectorAll('table')).forEach((table) => {
        const heading = table.querySelectorAll('thead tr th');
        Array.from(table.querySelectorAll('tbody tr')).forEach((row) => {
            Array.from(row.querySelectorAll('td')).forEach((column, i) => {
                if (heading[i]) {
                    column.setAttribute('data-label', heading[i].textContent || '');
                }
            });
        });
    });

    // Prevent double submission
    let disableSubmission = false;
    $('.disableSubmission').on('submit', function (e) {
        if (disableSubmission) {
            e.preventDefault();
        } else {
            disableSubmission = true;
        }
    });
})(jQuery);
