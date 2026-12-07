{
    const chapters = document.querySelector('.dental-browser__chapters');
    const viewport = document.querySelector('.dental-browser__viewport');
    const preview = viewport.querySelector('img');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    chapters.hidden = false;
    chapters.querySelectorAll('button').forEach(button => {
        button.addEventListener('click', () => {
            const scale = preview.clientHeight / Number(preview.getAttribute('height'));
            viewport.scrollTo({
                top: Number(button.dataset.previewY) * scale,
                behavior: reducedMotion.matches ? 'instant' : 'smooth',
            });
        });
    });
}
