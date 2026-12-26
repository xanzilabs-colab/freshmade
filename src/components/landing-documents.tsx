import type { ReactNode } from "react";

type Audience = "customers" | "vendors" | "riders";
export type LandingRoute =
  | { kind: "privacy" | "support"; slug: Audience; href: string }
  | { kind: "legal"; slug: "terms" | "data-rights" | "compliance"; href: string };

type DocumentSection = {
  heading: string;
  paragraphs?: ReactNode[];
  list?: string[];
};

type DocumentPage = {
  title: string;
  category: string;
  sections: DocumentSection[];
};

const audiences: Record<Audience, { name: string; app: string; description: string }> = {
  customers: {
    name: "Customers",
    app: "Fetcha",
    description: "Order food and fresh produce from cooks, bakers and growers near you.",
  },
  vendors: {
    name: "Vendors",
    app: "Fetcha Vendor",
    description: "Run your home kitchen or shop: take orders, manage your menu and get paid.",
  },
  riders: {
    name: "Drivers",
    app: "Fetcha Driver",
    description: "Deliver nearby orders on your own schedule and keep your earnings in one wallet.",
  },
};

const privacyDetails: Record<Audience, { who: string; collected: string[]; shared: string[] }> = {
  customers: {
    who: "customer",
    collected: [
      "Your name, WhatsApp number and optional email",
      "Delivery addresses and, with your permission, your device location",
      "Your orders, notes, promo codes and payment status (card details are handled by our payment provider and never stored by us)",
      "Ratings, support messages and basic device and usage data",
    ],
    shared: [
      "The vendor you order from (your first name, order and, for delivery, your address)",
      "The driver delivering your order (first name, drop-off address and handover code)",
      "Payment, messaging and hosting providers who process data on our behalf",
    ],
  },
  vendors: {
    who: "vendor",
    collected: [
      "Owner and business name, WhatsApp number, email and shop description",
      "Identity document and proof of banking, used to verify your business and pay you",
      "A live front-camera selfie, the date and time you accept vendor terms, and document-version fingerprints, used to verify and record your agreement",
      "Bank name, account holder and account details for payouts",
      "Shop location, menu, photos, prices, promotions and opening hours",
      "Orders, sales, wallet and payout history",
    ],
    shared: [
      "Customers see your shop name, area, menu and ratings",
      "Drivers see your pickup address and order details",
      "Authorized Fetcha reviewers to verify identity and review agreement evidence",
      "Our payment and banking partners to process payouts",
      "Authorities where the law requires it (for example tax requests)",
    ],
  },
  riders: {
    who: "driver",
    collected: [
      "Name, WhatsApp number, identity document and vehicle details",
      "Live location while you are online and on a delivery (never when you are offline)",
      "Job history, earnings, wallet and payout bank details",
      "Ratings, support messages and basic device data",
    ],
    shared: [
      "Customers see your first name, vehicle and live location during their delivery",
      "Vendors see your first name and the handover code",
      "Payment partners to process payouts and mapping providers to route deliveries",
    ],
  },
};

const commonPrivacySections = (audience: Audience): DocumentSection[] => {
  const details = privacyDetails[audience];
  return [
    {
      heading: "Who we are",
      paragraphs: [
        `Fetcha (Pty) Ltd (“Fetcha”, “we”) is the responsible party under the Protection of Personal Information Act 4 of 2013 (POPIA). This notice explains how we handle the personal information of ${details.who}s who use the ${audiences[audience].app} app and website.`,
      ],
    },
    { heading: "Information we collect", list: details.collected },
    {
      heading: "Why we use it",
      list: [
        "To create and secure your account and run the service",
        "To process orders, deliveries and payments",
        "To prevent fraud, verify identity and keep everyone safe",
        "To send service messages by WhatsApp, SMS or in-app, and marketing only where you have opted in",
        "To meet legal, tax and accounting obligations",
      ],
    },
    { heading: "Who we share it with", list: details.shared },
    {
      heading: "How long we keep it",
      paragraphs: [
        "Account details are kept while your account is active. Order and payment records are kept for five years for tax and consumer-protection purposes. Location pings are deleted after 90 days. You can ask us to delete your account at any time, subject to what the law requires us to keep.",
        ...(audience === "vendors" ? ["Vendor agreement selfies and acceptance records are stored privately and accessible to the vendor and authorized Fetcha reviewers. They are kept while the vendor account is active and as long as needed for legal, safety, and dispute-resolution obligations; you may make a data request using the contact details below."] : []),
      ],
    },
    {
      heading: "Security",
      paragraphs: [
        "We use encryption in transit, access controls and monitoring. No system is perfectly secure, and we will notify you and the Information Regulator if a breach affects your information, as POPIA requires.",
      ],
    },
    {
      heading: "Your rights",
      list: [
        "Ask what personal information we hold about you",
        "Ask us to correct or delete it",
        "Object to processing or withdraw consent",
        "Complain to the Information Regulator",
      ],
      paragraphs: [
        <>
          See the <a href="#/data-rights">data rights page</a> for how to make a request.
        </>,
      ],
    },
    {
      heading: "Children",
      paragraphs: ["Fetcha is for people aged 18 and over. We do not knowingly collect information from children."],
    },
    {
      heading: "Cookies and local storage",
      paragraphs: [
        "Our website uses only essential storage and basic privacy-friendly analytics. The apps store settings on your device so they work properly.",
      ],
    },
    {
      heading: "Contact us",
      paragraphs: [
        <>
          Information Officer: <a href="mailto:privacy@freshamade.app">privacy@freshamade.app</a>.
        </>,
      ],
    },
  ];
};

const termsPage: DocumentPage = {
  title: "Terms of service",
  category: "Legal",
  sections: [
    {
      heading: "1. About these terms",
      paragraphs: [
        "These terms govern your use of the Fetcha apps and website. By creating an account or placing, accepting or delivering an order, you agree to them. Fetcha is a marketplace: we connect customers, vendors and drivers but do not prepare food or employ vendors or drivers.",
      ],
    },
    {
      heading: "2. Accounts",
      paragraphs: ["You must be 18 or older and give accurate information. Keep your login and codes private. You are responsible for activity on your account."],
    },
    {
      heading: "3. Customers",
      list: [
        "Orders are a contract between you and the vendor. Prices and availability are set by the vendor.",
        "Pay online or by the method the vendor offers. Refunds follow the Consumer Protection Act 68 of 2008 and the vendor’s policy.",
        "Tell the vendor about allergies in your order note. Vendors are responsible for allergen information.",
      ],
    },
    {
      heading: "4. Vendors",
      list: [
        "You must hold any registrations and certificates required to sell food in your municipality and follow food-safety law.",
        "Keep your menu, prices, allergens and availability accurate and prepare orders in the time you set.",
        "Fees are shown in the vendor app. Online sales are credited to your wallet and paid out to your verified bank account.",
        "We may hold or reverse payouts for fraud, chargebacks or unresolved disputes.",
      ],
    },
    {
      heading: "5. Drivers",
      list: [
        "You act as an independent contractor, choose when to go online and which jobs to accept.",
        "You must have the legal right to work, a valid driver’s licence where required, and a roadworthy vehicle.",
        "Follow road laws and handle food hygienically. Confirm handovers with the code.",
      ],
    },
    {
      heading: "6. Not allowed",
      paragraphs: ["Fraud, harassment, illegal or unsafe goods, false listings, circumventing the platform to avoid fees, or abusing promotions."],
    },
    {
      heading: "7. Our liability",
      paragraphs: [
        "We provide the platform “as is”. To the extent the law allows, we are not liable for the acts of vendors or drivers or for indirect losses. Nothing limits rights you have under the Consumer Protection Act.",
      ],
    },
    {
      heading: "8. Suspension",
      paragraphs: ["We may suspend or close accounts that break these terms or put others at risk. You may close your account at any time."],
    },
    {
      heading: "9. Changes and law",
      paragraphs: ["We may update these terms and will tell you about material changes. These terms are governed by the laws of the Republic of South Africa."],
    },
    {
      heading: "10. Contact",
      paragraphs: [
        <>
          Questions: <a href="mailto:support@getfetcha.co.za">support@getfetcha.co.za</a>.
        </>,
      ],
    },
  ],
};

const dataRightsPage: DocumentPage = {
  title: "Your data rights (POPIA)",
  category: "Legal",
  sections: [
    {
      heading: "Your rights",
      paragraphs: [
        "Under POPIA you can ask for access to your information, correction of mistakes, deletion of information we no longer need, and you can object to processing or withdraw consent.",
      ],
    },
    {
      heading: "How to make a request",
      paragraphs: [
        <>
          Email <a href="mailto:privacy@freshamade.app">privacy@freshamade.app</a> from the address or WhatsApp number linked to your account, say which right you want to use, and tell us whether you are a customer, vendor or driver. You can also delete your account inside the app under More.
        </>,
      ],
    },
    {
      heading: "What happens next",
      paragraphs: [
        "We confirm your identity and respond within 30 days. Some records, such as tax and payment records, must be kept by law, and we will tell you if that applies.",
      ],
    },
    {
      heading: "Complaints",
      list: [
        "Information Regulator (South Africa)",
        "Enquiries: enquiries@inforegulator.org.za",
        "Complaints: complaints.IR@inforegulator.org.za",
        "Website: inforegulator.org.za",
      ],
    },
  ],
};

const compliancePage: DocumentPage = {
  title: "Trust and compliance",
  category: "Legal",
  sections: [
    {
      heading: "Our commitments",
      paragraphs: ["Fetcha is built for South African law and South African communities. This page summarises the frameworks we work within."],
    },
    {
      heading: "Privacy (POPIA)",
      paragraphs: ["Separate privacy notices for customers, vendors and drivers, a named Information Officer, breach notification and a simple process for data requests."],
    },
    {
      heading: "Consumer protection (CPA)",
      paragraphs: ["Clear pricing, accurate order information, fair cancellation and refund handling, and honest marketing."],
    },
    {
      heading: "Electronic transactions (ECTA)",
      paragraphs: ["Terms, receipts and order records are presented and kept electronically in line with the Electronic Communications and Transactions Act."],
    },
    {
      heading: "Payments and FICA-style checks",
      paragraphs: ["Card payments run through a certified payment provider and we never store full card numbers. Vendors and drivers are verified with ID and proof of banking before payouts."],
    },
    {
      heading: "Food safety",
      paragraphs: [
        "Vendors must be registered to sell food and follow the Foodstuffs, Cosmetics and Disinfectants Act and municipal health requirements, including regulations on premises and hygiene. Vendors are responsible for allergen information.",
      ],
    },
    {
      heading: "Driver safety and work",
      paragraphs: ["Drivers are independent and must hold the right to work and valid licences. We encourage safe driving and provide support for incidents."],
    },
    {
      heading: "Report a concern",
      paragraphs: [
        <>
          Email <a href="mailto:support@getfetcha.co.za">support@getfetcha.co.za</a> to report unsafe food, fraud or abuse.
        </>,
      ],
    },
  ],
};

const supportQuestions: Record<Audience, [string, string][]> = {
  customers: [
    ["How do I track my order?", "Open Orders in the app. You will see each stage, and the driver’s live location once your order is on the way."],
    ["My order is wrong or missing.", "Contact us from the order screen within 24 hours with a photo if possible and we will work with the vendor on a fix or refund."],
    ["Can I cancel?", "You can cancel before the vendor accepts your order. After that, contact the vendor or support."],
    ["How do I delete my account?", "Go to More, then Account, then Delete account, or email our Information Officer."],
  ],
  vendors: [
    ["How do I get verified?", "Add your business details, identity document and proof of banking in More. Review takes about one business day."],
    ["When do I get paid?", "Online sales go to your wallet when an order is completed. Request a payout and it is processed within 1 to 2 business days."],
    ["How do I pause orders?", "Switch off the Open toggle at the top of the app. Customers cannot order while you are closed."],
    ["An order has a problem.", "Decline it with a reason or contact support from the order screen."],
  ],
  riders: [
    ["How do I start?", "Complete verification in the app, then switch online. Jobs near you appear with pickup, drop-off and pay."],
    ["How do I confirm a handover?", "Ask the vendor for the order and the customer for their code, then confirm in the app."],
    ["When do I get paid?", "Earnings are added to your wallet after each delivery and can be paid out to your verified bank account."],
    ["I had an incident or an accident.", "Make sure you are safe first, then contact support straight away from the app or the WhatsApp line."],
  ],
};

function getDocument(route: LandingRoute): DocumentPage {
  if (route.kind === "privacy") {
    const audience = route.slug;
    return {
      title: `Privacy notice for ${audience}`,
      category: "Privacy",
      sections: commonPrivacySections(audience),
    };
  }

  if (route.kind === "support") {
    const audience = route.slug;
    return {
      title: `${audiences[audience].name} support`,
      category: "Support",
      sections: [
        {
          heading: "Contact us",
          paragraphs: [
            <>
              Email <a href="mailto:support@getfetcha.co.za">support@getfetcha.co.za</a>. We reply within one business day.
            </>,
          ],
        },
        ...supportQuestions[audience].map(([heading, answer]) => ({
          heading,
          paragraphs: [answer],
        })),
      ],
    };
  }

  return route.slug === "terms"
    ? termsPage
    : route.slug === "data-rights"
      ? dataRightsPage
      : compliancePage;
}

export function resolveLandingRoute(hash: string): LandingRoute | null {
  const path = hash.replace(/^#\/?/, "").replace(/\/+$/, "");
  const [kind, slug, ...extra] = path.split("/");
  if (extra.length > 0) return null;

  if (kind === "privacy" || kind === "support") {
    if (slug === "customers" || slug === "vendors" || slug === "riders") {
      return { kind, slug, href: `/${kind}/${slug}` };
    }
    return null;
  }

  if (kind === "terms" || kind === "data-rights" || kind === "compliance") {
    return { kind: "legal", slug: kind, href: `/${kind}` };
  }

  return null;
}

export function landingDocumentTitle(route: LandingRoute): string {
  return `${getDocument(route).title} — Fetcha`;
}

export function LandingDocument({ route }: { route: LandingRoute | null }) {
  if (!route) return null;

  const page = getDocument(route);
  const sideLinks = [
    { heading: "Privacy", label: "Customers", href: "/privacy/customers" },
    { label: "Vendors", href: "/privacy/vendors" },
    { label: "Drivers", href: "/privacy/riders" },
    { heading: "Legal", label: "Terms of service", href: "/terms" },
    { label: "Your data rights", href: "/data-rights" },
    { label: "Trust & compliance", href: "/compliance" },
    { heading: "Support", label: "Customers", href: "/support/customers" },
    { label: "Vendors", href: "/support/vendors" },
    { label: "Drivers", href: "/support/riders" },
  ];

  return (
    <section className={`legal ${route.kind === "legal" ? "account-document" : ""}`}>
      <div className="wrap doc">
        {route.kind === "legal" && (
          <a className="account-document-back" href="#/" aria-label="Back to Fetcha">‹</a>
        )}
        <aside className="side" aria-label="Legal and support pages">
          {sideLinks.map((link) => (
            <div key={link.href}>
              {link.heading && <h4>{link.heading}</h4>}
              <a
                href={`#${link.href}`}
                className={route.href === link.href ? "on" : undefined}
                aria-current={route.href === link.href ? "page" : undefined}
              >
                {link.label}
              </a>
            </div>
          ))}
        </aside>
        <article>
          <span className="pill">{page.category}</span>
          <h1>{page.title}</h1>
          <p className="up">Last updated: 6 December 2026</p>
          <div className="warn">
            Launch draft. Have a South African attorney review these documents and fill in company details before publishing.
          </div>
          {page.sections.map((section) => (
            <section key={section.heading}>
              <h3>{section.heading}</h3>
              {section.list && (
                <ul>
                  {section.list.map((item) => <li key={item}>{item}</li>)}
                </ul>
              )}
              {section.paragraphs?.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
            </section>
          ))}
        </article>
      </div>
    </section>
  );
}
