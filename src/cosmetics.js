// Shared shape for a cosmetic item, used by both the player-facing shop
// (src/shop.js) and the admin management endpoints (src/admin-cosmetics.js).
function publicCosmetic(c, owned) {
  return {
    id: String(c.id),
    name: c.name,
    type: c.type,
    rarity: c.rarity,
    section: c.section,
    price: c.price,
    imageUrl: c.icon_url,
    inShop: c.is_in_shop,
    owned: !!owned
  };
}

module.exports = { publicCosmetic };
