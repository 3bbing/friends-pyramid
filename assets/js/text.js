// Player names are user input. They are never put into HTML strings: templates contain an
// empty <span class="pname" data-pid="..."> and fillNames() sets the name with textContent.
const SafeText = (() => {
    function escapeAttr(value) {
        return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function nameSlot(playerId) {
        return `<span class="pname" data-pid="${escapeAttr(playerId ?? '')}"></span>`;
    }

    function fillNames(root, players) {
        if (!root) return;
        const list = Array.isArray(players) ? players : [];
        root.querySelectorAll('.pname').forEach(el => {
            const player = list.find(p => p.player_id === el.dataset.pid);
            el.textContent = player ? player.name : 'Unbekannt';
        });
    }

    return { nameSlot, fillNames };
})();
