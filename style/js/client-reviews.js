const reviewViewer = document.createElement('dialog');
reviewViewer.className = 'client-reviews-viewer';
reviewViewer.setAttribute('aria-label', 'Скриншот отзыва');

if (typeof reviewViewer.showModal === 'function') {
    const panel = document.createElement('div');
    const closeForm = document.createElement('form');
    const closeButton = document.createElement('button');
    const image = document.createElement('img');

    closeForm.method = 'dialog';
    closeButton.textContent = 'Закрыть';
    closeButton.autofocus = true;
    closeForm.append(closeButton);
    panel.append(closeForm, image);
    reviewViewer.append(panel);
    document.body.append(reviewViewer);

    let opener;
    document.querySelectorAll('.client-reviews__image').forEach(link => {
        link.addEventListener('click', event => {
            if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

            event.preventDefault();
            opener = link;
            image.alt = link.querySelector('img').alt;
            image.src = link.href;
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
