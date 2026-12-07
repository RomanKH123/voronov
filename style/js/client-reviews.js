const reviewViewer = document.createElement('dialog');
reviewViewer.className = 'client-reviews-viewer';

if (typeof reviewViewer.showModal === 'function') {
    const panel = document.createElement('div');
    const closeForm = document.createElement('form');
    const closeButton = document.createElement('button');
    const image = document.createElement('img');
    const fullSize = document.createElement('a');

    closeForm.method = 'dialog';
    fullSize.textContent = 'Полный размер ↗';
    fullSize.target = '_blank';
    fullSize.rel = 'noopener';
    closeButton.textContent = 'Закрыть';
    closeButton.autofocus = true;
    closeForm.append(fullSize, closeButton);
    panel.append(closeForm, image);
    reviewViewer.append(panel);
    document.body.append(reviewViewer);

    let opener;
    document.querySelectorAll('.client-reviews__image, [data-slide-preview]').forEach(link => {
        link.addEventListener('click', event => {
            if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

            event.preventDefault();
            opener = link;
            image.alt = link.querySelector('img').alt;
            image.src = link.href;
            const isSlide = link.hasAttribute('data-slide-preview');
            fullSize.hidden = !isSlide;
            fullSize.href = link.href;
            reviewViewer.setAttribute('aria-label', isSlide ? 'Слайд разбора сайта' : 'Скриншот отзыва');
            reviewViewer.showModal();
        });
    });

    reviewViewer.addEventListener('click', event => {
        if (event.target === reviewViewer) reviewViewer.close();
    });
    reviewViewer.addEventListener('close', () => {
        opener?.focus();
    });
}
