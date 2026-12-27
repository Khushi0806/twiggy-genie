"use client";

import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";

type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
type Profile = { diet: Diet; allergens: string[]; city: string; budget: number };
type ToolActivity = { type: string; toolName?: string; arguments?: Record<string, unknown>; message?: string; error?: string; result?: any };
type ChatEntry = { role: "user" | "assistant"; text: string; activity?: ToolActivity[] };
type Dish = { id: string; name: string; description?: string; price: number; vegType?: string; jainFriendly?: boolean; spiceLevel?: number; allergens?: string[]; prepMinutes?: number };
type Restaurant = { id: string; name: string; city?: string; cuisine?: string | string[]; cuisines?: string[]; rating?: number; priceBand?: number; isOpen?: boolean; address?: string };
type Cart = { restaurant?: Restaurant | null; items: Array<{ dishId: string; name: string; quantity: number; unitPrice: number; lineTotal: number }>; subtotal: number; total: number };
type Preview = { previewId: string; expiresAt?: string; restaurant?: Restaurant; items: Cart["items"]; subtotal: number; total: number };

const emptyCart: Cart = { restaurant: null, items: [], subtotal: 0, total: 0 };
const toolLabels: Record<string, string> = { search_restaurants: "Searching the live restaurant catalog", get_menu: "Opening a restaurant menu", add_to_cart: "Adding your selected dish", view_cart: "Refreshing your cart", preview_order: "Preparing an order preview", place_order: "Placing the confirmed order", track_order: "Checking order status", cancel_order: "Requesting order cancellation" };
const money = (value: number) => `₹${Number(value ?? 0).toLocaleString("en-IN")}`;
function unwrap(activity: ToolActivity): any { return activity.result?.structuredContent?.result ?? activity.result?.result ?? null; }
function readData(response: any): any { return response?.data ?? response; }
function chatErrorMessage(data: any): string {
  if (data?.code === "GEMINI_RATE_LIMITED") return "Gemini has reached its request limit. Please wait before trying again.";
  if (data?.code === "GEMINI_UNAVAILABLE") return "Gemini is temporarily unavailable. Please try again shortly.";
  if (data?.code === "MCP_UNAVAILABLE") return "Twiggy Genie’s catalog service is temporarily unavailable. Please try again shortly.";
  return typeof data?.error === "string" ? data.error : "Twiggy Genie couldn’t complete that request.";
}

export default function Home() {
  const [profile, setProfile] = useState<Profile>({ diet: "veg", allergens: [], city: "Bengaluru", budget: 800 });
  const [allergenText, setAllergenText] = useState("");
  const [hasSession, setHasSession] = useState(false);
  const [profileConfigured, setProfileConfigured] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [conversationId, setConversationId] = useState<string>();
  const [error, setError] = useState("");
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [cart, setCart] = useState<Cart>(emptyCart);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [ordinaryConfirmed, setOrdinaryConfirmed] = useState(false);
  const [highValueConfirmed, setHighValueConfirmed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [orderResult, setOrderResult] = useState<any>(null);
  const [cartBusy, setCartBusy] = useState<string | null>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const highValue = (preview?.total ?? 0) > 2000;

  useEffect(() => {
    let active = true;
    const savedConversation = window.sessionStorage.getItem("twiggy-conversation-id");
    if (savedConversation) setConversationId(savedConversation);
    fetch("/api/session", { cache: "no-store" }).then(r => r.json()).then(async data => {
      if (!active || !data.authenticated) return;
      setHasSession(true);
      setProfileConfigured(false);
      const response = await fetch("/api/cart", { cache: "no-store" });
      if (response.ok) setCart(readData(await response.json()));
    }).catch(() => { if (active) setError("Could not reach Twiggy Genie. Check that the API is running."); }).finally(() => { if (active) setSessionLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => { feedRef.current?.scrollTo({ top: feedRef.current.scrollHeight, behavior: "smooth" }); }, [messages, sending]);
  const profileSummary = useMemo(() => `${profile.diet} · ${profile.city || "your city"} · ${money(profile.budget)}`, [profile]);

  async function startSession(event: FormEvent) {
    event.preventDefault(); setError("");
    const next = { ...profile, city: profile.city.trim(), allergens: allergenText.split(",").map(x => x.trim()).filter(Boolean) };
    if (!next.city || !Number.isInteger(next.budget) || next.budget < 1) { setError("Add a city and a budget above ₹0."); return; }
    setSessionLoading(true);
    try {
      const response = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(next) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not create your food profile.");
      window.sessionStorage.removeItem("twiggy-conversation-id"); setConversationId(undefined); setRestaurants([]); setDishes([]); setPreview(null); setOrdinaryConfirmed(false); setHighValueConfirmed(false); setOrderResult(null);
      setProfile(next); setProfileConfigured(true); setHasSession(true);
      setMessages([{ role: "assistant", text: `Hi! I’m Twiggy Genie. I’ll look for ${next.diet} food around ${next.city} and keep your ₹${next.budget} budget and allergen notes in mind. What are you craving?` }]);
      const cartResponse = await fetch("/api/cart", { cache: "no-store" });
      if (cartResponse.ok) setCart(readData(await cartResponse.json()));
    } catch (e) { setError(e instanceof Error ? e.message : "Could not start a session."); }
    finally { setSessionLoading(false); }
  }

  function applyActivity(activity: ToolActivity[]) {
    for (const item of activity) {
      if (item.type !== "tool_result") continue;
      const data = unwrap(item); if (!data) continue;
      if (item.toolName === "search_restaurants" && Array.isArray(data.items)) setRestaurants(data.items);
      if (item.toolName === "get_menu" && Array.isArray(data.dishes)) { setDishes(data.dishes); setRestaurants(current => data.restaurant ? [data.restaurant, ...current.filter(r => r.id !== data.restaurant.id)] : current); }
      if (["add_to_cart", "view_cart"].includes(item.toolName ?? "") && Array.isArray(data.items)) {
        setCart(data);
        if (item.toolName === "add_to_cart") { setPreview(null); setOrdinaryConfirmed(false); setHighValueConfirmed(false); }
      }
      if (item.toolName === "preview_order" && typeof data.previewId === "string") { setPreview(data); setOrdinaryConfirmed(false); setHighValueConfirmed(false); setOrderResult(null); }
      if (item.toolName === "place_order") { setOrderResult(data); setPreview(null); setOrdinaryConfirmed(false); setHighValueConfirmed(false); }
    }
  }

  async function sendMessage(text = draft) {
    const message = text.trim(); if (!message || sending || !hasSession) return;
    setDraft(""); setError(""); setSending(true); setMessages(current => [...current, { role: "user", text: message }]);
    try {
      const response = await fetch("/api/agent/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...(conversationId ? { conversationId } : {}), message }) });
      const data = await response.json(); if (data.conversationId) { setConversationId(data.conversationId); window.sessionStorage.setItem("twiggy-conversation-id", data.conversationId); }
      if (!response.ok) throw new Error(chatErrorMessage(data));
      const activity = Array.isArray(data.activity) ? data.activity : []; applyActivity(activity);
      setMessages(current => [...current, { role: "assistant", text: data.message ?? "I’m here to help.", activity }]);
    } catch (e) { const text = e instanceof Error ? e.message : "Twiggy Genie couldn’t complete that request."; setError(text); setMessages(current => [...current, { role: "assistant", text }]); }
    finally { setSending(false); }
  }

  async function changeCart(dishId: string, quantity: number) {
    setCartBusy(dishId); setError("");
    try {
      const response = quantity <= 0 ? await fetch(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: "DELETE" }) : await fetch(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ quantity }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "Could not update the cart.");
      setCart(readData(data)); setPreview(null); setOrdinaryConfirmed(false); setHighValueConfirmed(false);
      setMessages(current => [...current, { role: "assistant", text: "Cart updated. Any previous preview is no longer active, so ask me for a fresh preview before confirming." }]);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not update the cart."); }
    finally { setCartBusy(null); }
  }

  async function confirm(action: "confirm" | "high_value_confirm") {
    if (!preview) return; setConfirming(true); setError("");
    try {
      const response = await fetch(`/api/orders/previews/${encodeURIComponent(preview.previewId)}/confirm`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error ?? "This preview can’t be confirmed. Request a fresh preview.");
      if (action === "confirm") setOrdinaryConfirmed(true); else setHighValueConfirmed(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not confirm this preview."); }
    finally { setConfirming(false); }
  }

  async function placeOrder() {
    if (!preview || !ordinaryConfirmed || (highValue && !highValueConfirmed)) return; setPlacing(true); setError("");
    try {
      const response = await fetch(`/api/orders/previews/${encodeURIComponent(preview.previewId)}/place`, { method: "POST" });
      const body = await response.json(); if (!response.ok) throw new Error(body.error ?? "The order could not be placed. Request a fresh preview.");
      setOrderResult(readData(body)); setPreview(null); setOrdinaryConfirmed(false); setHighValueConfirmed(false); setCart(emptyCart);
    } catch (e) { setError(e instanceof Error ? e.message : "The order could not be placed."); }
    finally { setPlacing(false); }
  }

  async function signOut() {
    await fetch("/api/session", { method: "DELETE" }); window.sessionStorage.removeItem("twiggy-conversation-id"); setHasSession(false); setProfileConfigured(false); setMessages([]); setConversationId(undefined); setRestaurants([]); setDishes([]); setCart(emptyCart); setPreview(null); setOrderResult(null); setOrdinaryConfirmed(false); setHighValueConfirmed(false);
  }
  function onComposerKey(event: KeyboardEvent<HTMLTextAreaElement>) { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }

  if (sessionLoading && !hasSession) return <main className="splash"><div className="brand-mark">t</div><p>Waking up Twiggy Genie…</p></main>;
  if (!hasSession) return <main className="setup-shell">
    <section className="setup-hero"><div className="brand-lockup"><span className="brand-mark">t</span><span>Twiggy <b>Genie</b></span></div><div className="hero-copy"><span className="eyebrow">YOUR TABLE, YOUR WAY</span><h1>Cravings meet<br/><em>good choices.</em></h1><p>Tell Genie what you love, what to avoid, and where you’re hungry. Then chat your way to something delicious.</p><div className="hero-tags"><span>✦ English + Hinglish</span><span>♧ Diet-aware</span><span>⌁ Live menus</span></div></div><div className="hero-orbit" aria-hidden="true"><span className="orbit-plate">🥗</span><span className="orbit-dot dot-one">✦</span><span className="orbit-dot dot-two">✳</span><span className="orbit-dot dot-three">♡</span></div><small className="hero-foot">A little magic. A lot of real food.</small></section>
    <section className="setup-card-wrap"><form className="setup-card" onSubmit={startSession}><span className="eyebrow">LET’S MAKE IT YOURS</span><h2>First, your food profile</h2><p className="muted">Genie uses this to keep recommendations relevant and safe.</p>
      <label>Diet preference<select value={profile.diet} onChange={e => setProfile({ ...profile, diet: e.target.value as Diet })}><option value="veg">Vegetarian</option><option value="jain">Jain</option><option value="eggetarian">Eggetarian</option><option value="nonveg">Non-vegetarian</option></select></label>
      <label>City<input value={profile.city} onChange={e => setProfile({ ...profile, city: e.target.value })} placeholder="Bengaluru" required/></label>
      <label>Allergens to avoid <span className="optional">optional · comma separated</span><input value={allergenText} onChange={e => setAllergenText(e.target.value)} placeholder="peanuts, dairy"/></label>
      <label>Budget per order<div className="budget-input"><span>₹</span><input type="number" min="1" max="1000000" value={profile.budget} onChange={e => setProfile({ ...profile, budget: Number(e.target.value) })} required/></div></label>
      {error && <p className="error-box" role="alert">{error}</p>}<button className="primary-button wide" type="submit" disabled={sessionLoading}>{sessionLoading ? "Creating your profile…" : "Meet your Genie"}<span aria-hidden="true">→</span></button><p className="privacy-note">Your food profile stays with your private session.</p>
    </form></section>
  </main>;

  return <main className="app-shell">
    <header className="topbar"><div className="brand-lockup"><span className="brand-mark">t</span><span>Twiggy <b>Genie</b></span></div><div className="topbar-center"><span className="status-pip"/> Your food, figured out</div><div className="topbar-actions"><span className="profile-pill"><span className="tiny-leaf">♧</span>{profileConfigured ? profileSummary : "Saved food profile"}</span><button className="quiet-button" disabled={sending} onClick={signOut}>New profile</button></div></header>
    <div className="workspace-grid">
      <aside className="left-rail"><div className="rail-label">YOUR GENIE</div><div className="genie-card"><div className="genie-avatar">✦</div><div><b>Ready when you are</b><small>English · Hinglish · food</small></div><span className="online-dot"/></div><div className="rail-label section-gap">QUICK STARTS</div><div className="suggestion-list"><button disabled={sending} onClick={() => void sendMessage("Find vegetarian restaurants in Bengaluru.")}>⌕ <span>Find a restaurant</span></button><button disabled={sending} onClick={() => void sendMessage("Mujhe ₹300 ke andar kuch veg khana hai.")}>✧ <span>Suggest something veg</span></button><button disabled={sending} onClick={() => void sendMessage("Show me my cart.")}>▤ <span>View my cart</span></button><button disabled={sending} onClick={() => void sendMessage("Preview my order. Do not place it.")}>◷ <span>Preview my order</span></button></div><div className="rail-tip"><span>✦</span><p><b>Good to know</b><br/>Your allergies and diet are checked by the backend on every cart and order action.</p></div></aside>
      <section className="chat-column" aria-label="Twiggy Genie conversation"><div className="chat-heading"><div><span className="eyebrow">YOUR PERSONAL FOOD GUIDE</span><h1>What sounds good?</h1></div><span className="chat-language">EN <i/> हिं</span></div>
        <div className="chat-feed" ref={feedRef} aria-live="polite">{messages.length === 0 && <div className="welcome-panel"><div className="welcome-spark">✦</div><h2>Namaste! What are we craving?</h2><p>Ask for a restaurant, browse a real menu, or tell me what you feel like eating.</p><div className="prompt-chips"><button disabled={sending} onClick={() => void sendMessage("Find vegetarian restaurants in Bengaluru.")}>Veg spots near me <span>↗</span></button><button disabled={sending} onClick={() => void sendMessage("Mujhe kuch chatpata chahiye, ₹300 ke andar.")}>“Kuch chatpata?” <span>↗</span></button><button disabled={sending} onClick={() => void sendMessage("Show me the menu for R001.")}>Browse a menu <span>↗</span></button></div></div>}
          {messages.map((entry, index) => <div className={`message-row ${entry.role}`} key={`${index}-${entry.role}`}><div className={`message-avatar ${entry.role}`}>{entry.role === "assistant" ? "✦" : "You"}</div><div className="message-body"><div className="message-bubble">{entry.text}</div>{entry.activity?.length ? <div className="activity-stack">{entry.activity.map((activity, i) => <details className={`activity-item ${activity.type}`} key={`${activity.toolName ?? activity.type}-${i}`}><summary><span className={`activity-icon ${activity.type}`}>{activity.type === "tool_call" ? "↗" : activity.type === "tool_error" ? "!" : "✓"}</span><span>{activity.toolName ? toolLabels[activity.toolName] ?? activity.toolName : activity.message ?? activity.error ?? "Assistant update"}</span>{activity.toolName && <code>{activity.toolName}</code>}</summary>{activity.type === "tool_result" && <pre>{JSON.stringify(unwrap(activity), null, 2)}</pre>}{activity.type === "tool_error" && <p className="activity-error">{activity.error ?? "This tool could not complete."}</p>}</details>)}</div> : null}</div></div>)}
          {sending && <div className="message-row assistant"><div className="message-avatar assistant">✦</div><div className="typing-card"><span/><span/><span/><small>Genie is checking the live catalog…</small></div></div>}
        </div>
        {error && <div className="chat-error" role="alert"><span>!</span>{error}<button onClick={() => setError("")} aria-label="Dismiss error">×</button></div>}
        <form className="composer" onSubmit={e => { e.preventDefault(); void sendMessage(); }}><textarea aria-label="Message Twiggy Genie" value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={onComposerKey} placeholder="Tell Genie what you’re craving…" rows={1} disabled={sending}/><div className="composer-footer"><span>Enter to send · Shift + Enter for a new line</span><button className="send-button" type="submit" disabled={!draft.trim() || sending} aria-label="Send message">➤</button></div></form><p className="chat-footnote">Restaurant and dish details come from the live Twiggy catalog. Always review your order preview.</p>
      </section>
      <aside className="right-rail" aria-label="Your order"><div className="panel-heading"><div><span className="eyebrow">LIVE ORDER</span><h2>Your basket <span>{cart.items.length}</span></h2></div><button className="icon-button" disabled={sending} onClick={() => void sendMessage("Show me my cart.")} aria-label="Refresh cart">↻</button></div>
        <div className="cart-location">{cart.restaurant?.name ? <><span className="online-dot"/>{cart.restaurant.name}</> : <><span className="location-icon">⌖</span>Your cart is waiting</>}</div>
        {cart.items.length === 0 ? <div className="empty-cart"><div className="empty-bowl">♧</div><b>A little room for something lovely</b><p>Your selected dishes will show up here.</p></div> : <div className="cart-list">{cart.items.map(item => <div className="cart-line" key={item.dishId}><div className="dish-mini-mark">{item.dishId.slice(-1)}</div><div className="cart-line-main"><b>{item.name}</b><small>{item.dishId} · {money(item.unitPrice)} each</small><div className="quantity-control"><button disabled={cartBusy === item.dishId} onClick={() => void changeCart(item.dishId, item.quantity - 1)} aria-label={`Remove one ${item.name}`}>−</button><span>{item.quantity}</span><button disabled={cartBusy === item.dishId} onClick={() => void changeCart(item.dishId, item.quantity + 1)} aria-label={`Add one ${item.name}`}>+</button><button className="remove-item" disabled={cartBusy === item.dishId} onClick={() => void changeCart(item.dishId, 0)}>Remove</button></div></div><strong>{money(item.lineTotal)}</strong></div>)}</div>}
        <div className="cart-total"><span>Subtotal</span><b>{money(cart.subtotal)}</b><span>Total</span><b className="total-amount">{money(cart.total)}</b></div>
        {restaurants.length > 0 && <section className="catalog-panel"><div className="catalog-heading"><span className="eyebrow">LIVE RESTAURANTS</span><span>{restaurants.length} found</span></div>{restaurants.slice(0, 3).map(r => <div className="restaurant-line" key={r.id}><div><b>{r.name}</b><small>{r.id} · {r.cuisine ?? r.cuisines?.join(", ") ?? r.city ?? "Live catalog"}</small></div><span className={r.isOpen ? "open-badge" : "closed-badge"}>{r.isOpen ? "Open" : "Closed"}</span></div>)}</section>}
        {dishes.length > 0 && <section className="catalog-panel"><div className="catalog-heading"><span className="eyebrow">FROM THE MENU</span><span>{dishes.length} shown</span></div>{dishes.slice(0, 5).map(dish => <div className="dish-line" key={dish.id}><div><b>{dish.name}</b><small>{dish.id} · {dish.vegType ?? "dish"}{dish.spiceLevel ? ` · spice ${dish.spiceLevel}/5` : ""}</small><strong>{money(dish.price)}</strong></div><button onClick={() => void sendMessage(`I select ${dish.id}. Please add one ${dish.id} to my cart.`)} disabled={sending} aria-label={`Select ${dish.name} and add it`}>+</button></div>)}</section>}
        {preview && <section className="preview-card"><div className="preview-top"><span className="eyebrow">ORDER PREVIEW</span><span className="preview-lock">⌑ Verified</span></div><h3>One last look</h3><p className="preview-restaurant">{preview.restaurant?.name ?? cart.restaurant?.name ?? "Restaurant"}</p><div className="preview-items">{preview.items.map(item => <div key={item.dishId}><span>{item.quantity} × {item.name}</span><b>{money(item.lineTotal)}</b></div>)}</div><div className="preview-total"><span>Total</span><b>{money(preview.total)}</b></div>{preview.expiresAt && <small className="expiry-note">Preview expires {new Date(preview.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>}
          {!ordinaryConfirmed ? <button className="primary-button wide confirm-button" disabled={confirming} onClick={() => void confirm("confirm")}>{confirming ? "Recording confirmation…" : "I confirm this preview"}</button> : <div className="confirmed-note">✓ Ordinary confirmation recorded</div>}
          {highValue && <div className="high-value-box"><b>Separate confirmation needed</b><p>This order is above ₹2,000. Confirm this high-value order separately.</p><button className="secondary-button wide" disabled={!ordinaryConfirmed || confirming || highValueConfirmed} onClick={() => void confirm("high_value_confirm")}>{highValueConfirmed ? "High-value confirmation recorded" : confirming ? "Recording confirmation…" : "Confirm high-value order"}</button></div>}
          <button className="place-button wide" disabled={!ordinaryConfirmed || (highValue && !highValueConfirmed) || placing} onClick={() => void placeOrder()}>{placing ? "Placing order…" : "Place confirmed order"}<span>→</span></button><p className="confirm-footnote">Each confirmation is a separate authenticated backend action for this exact preview.</p>
        </section>}
        {orderResult && <section className="placed-card" role="status"><span>✓</span><div><b>Order placed</b><p>{orderResult.id ? `Order ${orderResult.id}` : "Your order was accepted by the API."}{orderResult.status ? ` · ${orderResult.status}` : ""}</p></div></section>}
        <button className="preview-ask" disabled={sending || cart.items.length === 0} onClick={() => void sendMessage("Preview my current cart and show every item and the full total. Do not place it.")}>Review order preview <span>↗</span></button>
      </aside>
    </div><footer className="app-footer"><span>✦ Twiggy Genie</span><span>Real menus. Thoughtful choices. Your call.</span></footer>
  </main>;
}
