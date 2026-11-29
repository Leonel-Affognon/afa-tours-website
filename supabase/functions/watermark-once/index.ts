// Fonction désactivée : le filigrane des photos déjà en ligne se fait depuis l'admin (Photos et vidéos),
// car il faut détecter les visages, ce que le serveur gratuit ne peut pas faire.
Deno.serve(() => new Response(JSON.stringify({ error: "disabled" }), { status: 410, headers: { "Content-Type": "application/json" } }));
