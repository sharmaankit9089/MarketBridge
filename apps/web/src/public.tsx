import { useEffect, useState } from "react";
import { Link, NavLink } from "react-router";
import {
  ArrowRight,
  Check,
  CheckCheck,
  MessageCircle,
  UsersRound,
  ChartNoAxesCombined,
  QrCode,
  Send,
  ShieldCheck,
  Menu,
  X,
  Moon,
  Sun,
} from "lucide-react";
import { z } from "zod";
import "./site.css";
export function Theme() {
  const [dark, set] = useState(
    () => localStorage.getItem("mb-theme") === "dark",
  );
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("mb-theme", dark ? "dark" : "light");
  }, [dark]);
  return (
    <button
      className="theme"
      aria-label={dark ? "Use light mode" : "Use dark mode"}
      onClick={() => set(!dark)}
    >
      {dark ? <Sun size={19} /> : <Moon size={19} />}
    </button>
  );
}
export const Logo = () => (
  <Link to="/" className="brand">
    <img alt="" src="/mark.svg" />
    MarketBridge
  </Link>
);
const features = [
  [
    QrCode,
    "Collect opt-ins",
    "Place a shop QR code at the counter. Customers choose whether to subscribe in WhatsApp.",
  ],
  [
    UsersRound,
    "Know your customers",
    "See consent history, find repeat visitors and group customers with tags.",
  ],
  [
    Send,
    "Send relevant offers",
    "Personalise approved templates, preview your audience and schedule broadcasts.",
  ],
  [
    ChartNoAxesCombined,
    "Measure delivery",
    "Review delivered, read and failed messages without counting the same recipient twice.",
  ],
  [
    ShieldCheck,
    "Respect every opt-out",
    "Consent is checked again before dispatch, including for scheduled messages.",
  ],
  [
    MessageCircle,
    "Work as a team",
    "Invite staff and choose who can manage customers, templates and campaigns.",
  ],
] as const;
function Features({ all = false }: { all?: boolean }) {
  return (
    <div className="benefits">
      {features.slice(0, all ? 6 : 3).map(([Icon, title, body]) => (
        <article key={title}>
          <span>
            <Icon size={23} />
          </span>
          <h3>{title}</h3>
          <p>{body}</p>
        </article>
      ))}
    </div>
  );
}
const prices = z.object({
  mode: z.string(),
  live: z.boolean().optional(),
  plans: z.array(
    z.object({
      _id: z.string(),
      name: z.string(),
      description: z.string(),
      priceInPaise: z.number(),
      customerLimit: z.number(),
      staffLimit: z.number(),
      campaignEntitlements: z.boolean(),
      features: z.array(z.string()),
    }),
  ),
});
function Pricing() {
  const [plans, set] = useState<z.infer<typeof prices>>(),
    [failed, fail] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    fail(false);
    fetch(
      (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:5000/api/v1") +
        "/pricing",
      { signal: abort.signal },
    )
      .then((r) => r.json())
      .then((r) => set(prices.parse(r.data)))
      .catch(() => {
        if (!abort.signal.aborted) fail(true);
      });
    return () => abort.abort();
  }, [attempt]);
  if (failed)
    return (
      <p role="alert">
        Plans unavailable.{" "}
        <button className="cta" onClick={() => retry(attempt + 1)}>
          Try again
        </button>
      </p>
    );
  if (!plans) return <p role="status">Loading monthly plans…</p>;
  return (
    <>
      <p>
        {plans.mode === "mock"
          ? "Example plans · Mock billing"
          : plans.live
            ? "Razorpay monthly plans"
            : "Razorpay test plans"}{" "}
        · WhatsApp messaging fees are separate.
      </p>
      {!plans.plans.length ? (
        <p>
          Monthly plans have not been published yet.{" "}
          <Link to="/contact">Contact us</Link> for availability.
        </p>
      ) : (
        <div className="benefits">
          {plans.plans.map((p) => (
            <article key={p._id}>
              <h3>{p.name}</h3>
              <strong>
                ₹{(p.priceInPaise / 100).toLocaleString("en-IN")} / month
              </strong>
              <p>{p.description}</p>
              <p>
                {p.features.join(", ")} · {p.staffLimit} staff
              </p>
              {p.campaignEntitlements && (
                <p>Up to {p.customerLimit} recipients per campaign</p>
              )}
              <Link className="cta" to="/register">
                Register your shop
              </Link>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
const links = {
  features: "Features",
  pricing: "Pricing",
  about: "About",
  contact: "Contact",
};
const legal = {
  privacy: [
    "Privacy policy",
    "Shop owners provide account and business information. WhatsApp interactions can include a phone number, contact identifier, messages and consent records. MarketBridge uses these to manage subscriptions, process campaigns and support business accounts.",
    "WhatsApp, Brevo and Razorpay may process information when their integrations are enabled. Payment details are entered through hosted Checkout. To withdraw marketing permission, send STOP to the shop. Contact your shop or account support to request access or deletion.",
    "Retention periods, lawful bases, regional rights and company contact details require confirmation before launch.",
  ],
  terms: [
    "Terms of service",
    "Shopkeepers must be authorised to use their business identity and WhatsApp account. Only contact people who have opted in, honour withdrawals and comply with messaging rules.",
    "Monthly subscriptions renew under the terms shown at checkout. Messaging costs are separate. Review the effective date when cancelling or changing a plan. Access to paid features may end after a failed renewal.",
    "Refunds, disputes, liability and governing law require formal commercial and legal approval.",
  ],
};
export function PublicSite({ page }: { page: string }) {
  const [menu, toggle] = useState(false);
  const policy = legal[page as keyof typeof legal];
  const heading =
    (
      {
        features: "Tools for your shop",
        pricing: "Monthly plans",
        about: "Built for local businesses",
        contact: "How can we help?",
      } as Record<string, string>
    )[page] ?? policy?.[0];
  return (
    <div className="public">
      <header className="top wrap">
        <Logo />
        <nav className={menu ? "expanded" : ""}>
          {Object.entries(links).map(([url, label]) => (
            <NavLink key={url} to={"/" + url}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="actions">
          <Theme />
          <Link to="/login">Sign in</Link>
          <Link className="cta" to="/register">
            Get started <ArrowRight size={17} />
          </Link>
          <button
            className="mobile-menu"
            aria-expanded={menu}
            aria-label="Menu"
            onClick={() => toggle(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </div>
      </header>
      {page === "home" ? (
        <main>
          <div className="hero wrap">
            <div className="pitch">
              <div className="tag">
                <MessageCircle size={16} /> WhatsApp marketing for local shops
              </div>
              <h1>
                Bring customers
                <br />
                back to <em>your shop.</em>
              </h1>
              <p>
                Turn in-store visits into WhatsApp subscribers. Organise your
                customer list and send personalised offers, all in one place.
              </p>
              <div className="hero-actions">
                <Link className="cta" to="/register">
                  Register your shop <ArrowRight size={19} />
                </Link>
                <a className="secondary" href="#/features">
                  Explore features
                </a>
              </div>
              <small>
                <Check size={16} /> Opt-in messaging <Check size={16} /> No
                customer app needed
              </small>
            </div>
            <div
              className="visual"
              aria-label="Illustration of a flower shop with an example WhatsApp conversation"
            >
              <img src="/shop.svg" alt="Bloom and Co. flower shop" />
              <div className="bubble first">
                <span>
                  <MessageCircle size={23} />
                </span>
                <div>
                  <strong>New subscriber</strong>
                  <p>Joined via shop QR code</p>
                </div>
              </div>
              <div className="bubble last">
                <div>
                  <strong>Weekend special 🌷</strong>
                  <p>Fresh bouquets are in!</p>
                  <small>
                    10:24 am <CheckCheck size={15} />
                  </small>
                </div>
              </div>
            </div>
          </div>
          <section className="steps">
            <div className="wrap">
              <div className="kicker">HOW IT WORKS</div>
              <h2>From first visit to repeat business</h2>
              <Features />
            </div>
          </section>
        </main>
      ) : (
        <main className="wrap content">
          <div className="kicker">MARKETBRIDGE</div>
          <h1>{heading}</h1>
          {page === "features" && <Features all />}
          {page === "pricing" && <Pricing />}
          {page === "about" && (
            <>
              <p>
                When a customer discovers a local shop, staying in touch should
                be their choice. MarketBridge gives independent retailers a way
                to collect that permission at the counter and keep a record of
                it.
              </p>
              <p>
                Shop teams can manage customer lists, schedule relevant WhatsApp
                offers and see which messages reached people.
              </p>
              <Link className="cta" to="/features">
                Explore features <ArrowRight size={16} />
              </Link>
            </>
          )}
          {page === "contact" && (
            <>
              <p>
                For help with a shop, payment or campaign, sign in, open your
                shop and select Help and Support. You can track replies there,
                including while approval is pending.
              </p>
              <Link className="cta" to="/login">
                Sign in for support
              </Link>
              <p>
                Need access to your account?{" "}
                <Link to="/forgot">Reset your password</Link> or{" "}
                <Link to="/resend">request a new verification email</Link>.
              </p>
              {import.meta.env.VITE_SUPPORT_EMAIL && (
                <a href={"mailto:" + import.meta.env.VITE_SUPPORT_EMAIL}>
                  {import.meta.env.VITE_SUPPORT_EMAIL}
                </a>
              )}
            </>
          )}
          {policy && (
            <>
              <strong>
                Draft · Requires business and legal review before publication.
              </strong>
              {policy.slice(1).map((p) => (
                <p key={p}>{p}</p>
              ))}
            </>
          )}
        </main>
      )}
      <footer className="wrap">
        <Logo />
        <Link to="/status">Service status</Link>
        <Link to="/privacy">Privacy policy</Link>
        <Link to="/terms">Terms of service</Link>
        <Link to="/contact">Support</Link>
      </footer>
    </div>
  );
}
