export type VendorLegalDocument = {
  title: string;
  sections: { heading: string; paragraphs: string[] }[];
};

export const vendorTerms: VendorLegalDocument = {
  title: "Vendor Terms of Use & Service Agreement",
  sections: [
    {
      heading: "1. The agreement and the platform",
      paragraphs: [
        "These terms apply when you create or operate a vendor account on Fetcha. By accepting them, you confirm that you are authorised to bind the business shown in your vendor profile and that the information you provide is accurate and kept up to date.",
        "Fetcha provides an ordering and marketplace service that connects customers with independent vendors. Unless a separate written agreement says otherwise, you remain an independent business and are responsible for your products, staff, premises, licences, taxes, and fulfilment of each order. Fetcha does not prepare or sell your food.",
      ],
    },
    {
      heading: "2. Your account and listing",
      paragraphs: [
        "Keep your sign-in details secure and promptly report suspected unauthorised access. You must maintain accurate business, contact, location, banking, menu, price, availability, allergen, and fulfilment information. You may only list products you are legally permitted and able to supply.",
        "You are responsible for keeping menu descriptions and photographs accurate, honouring displayed prices, and promptly marking unavailable items. Do not list unlawful, unsafe, counterfeit, or misleading products or use the service to harass, discriminate against, or defraud any person.",
      ],
    },
    {
      heading: "3. Orders, fulfilment, and cancellations",
      paragraphs: [
        "Monitor incoming orders and keep your opening hours and delivery or collection settings current. When you accept an order, prepare the items as described, observe the stated preparation time, package them safely, and make them available using the fulfilment method selected by the customer.",
        "If you cannot fulfil an order or an item, contact the customer through the available order channel and follow the platform's cancellation or adjustment process promptly. Repeated avoidable cancellations, failure to fulfil accepted orders, or misleading availability may result in restrictions or suspension. Customer cancellations, refunds, and order adjustments are handled under the applicable platform workflow and consumer law.",
      ],
    },
    {
      heading: "4. Free trial, subscriptions, fees, and payouts",
      paragraphs: [
        "Every new vendor account receives a seven-day free trial starting on the date the account is registered. When the trial ends, a paid subscription is required to keep the store live: R35 buys 24 hours of access, and R180 buys seven days. Both plans have 0% commission and no in-store price markup.",
        "The subscription price is taken from available earnings-wallet funds first. If the wallet balance is insufficient, the remaining amount must be paid online through Paystack. A store is paused when its trial or paid subscription expires without renewal. Choose or renew a plan in the vendor subscription page; charges are not taken without that plan selection.",
        "Any other applicable service charges, delivery charges, promotions, and adjustments are shown in the vendor dashboard before they apply. Review the fee information in your account and contact support if it is unclear.",
        "Payouts are made to the verified account details on your vendor profile, subject to the payout schedule and any disclosed processing times. You are responsible for keeping those details correct. Refunds, chargebacks, adjustments, lawful deductions, subscriptions, and amounts owed may affect a payout; Fetcha will provide the available transaction detail in your account or through support.",
        "You remain responsible for your taxes, records, and any reporting or invoices required for your business. Do not submit another person's banking details unless you are authorised to do so.",
      ],
    },
    {
      heading: "5. Conduct and compliance",
      paragraphs: [
        "Treat customers, drivers, other vendors, and Fetcha staff lawfully and respectfully. Protect customer information, use it only to fulfil the relevant order, and do not contact customers for unrelated marketing unless you have a lawful basis and any required consent.",
        "You must comply with applicable food, consumer, privacy, employment, licensing, and tax requirements. The Food Safety, Hygiene, and Consumer Accountability Policy forms part of your vendor obligations. Fetcha may request reasonable information to investigate a complaint or verify your account.",
      ],
    },
    {
      heading: "6. Changes, restrictions, and ending access",
      paragraphs: [
        "Fetcha may update platform features or these terms. Material changes will be communicated through the service or another reasonable channel before they take effect where practicable. Continued use after an updated agreement takes effect means acceptance only where the law permits; Fetcha may ask you to record acceptance again.",
        "Fetcha may restrict listings, pause orders, suspend, or remove an account where reasonably necessary for safety, suspected unlawful activity, serious or repeated breaches, non-payment, or protection of customers and the platform. Where appropriate, we will explain the reason and provide a way to contact support or challenge a decision. You may stop using the platform and contact support about closing your account; outstanding orders, payments, records, and legal obligations may still need to be resolved.",
      ],
    },
    {
      heading: "7. Responsibility and contact",
      paragraphs: [
        "Nothing in these terms removes a right or responsibility that cannot lawfully be excluded. To the extent permitted by law, each party is responsible for losses caused by its own breach, negligence, or unlawful conduct. Fetcha does not guarantee uninterrupted access or a particular sales volume.",
        "For questions about these terms, fees, or an account decision, contact Fetcha through the vendor Support inbox. These terms operate alongside applicable law and any separate written agreement between you and Fetcha.",
      ],
    },
  ],
};

export const foodSafetyPolicy: VendorLegalDocument = {
  title: "Food Safety, Hygiene, and Consumer Accountability Policy",
  sections: [
    {
      heading: "1. Vendor responsibility",
      paragraphs: [
        "You are solely responsible for the freshness, quality, safe preparation, storage, packaging, and hygiene of every food or drink item you offer and supply. Fetcha provides an ordering platform; listing a product on Fetcha does not mean that Fetcha inspected, prepared, tested, or certified it.",
        "You must follow all applicable food-safety, public-health, consumer-protection, and licensing requirements, including any required permits, inspections, records, and staff training for your business and location.",
      ],
    },
    {
      heading: "2. Ingredients, preparation, and hygiene",
      paragraphs: [
        "Use ingredients that are fresh, traceable where required, stored at safe temperatures, and within their use-by dates. Do not use contaminated, spoiled, recalled, or otherwise unsafe ingredients. Prevent cross-contamination between raw and ready-to-eat foods and between ingredients that may cause allergic reactions.",
        "Maintain clean premises, utensils, equipment, work surfaces, storage areas, and hand-washing facilities. Anyone handling food must observe proper hand hygiene and must not handle food while ill or in a condition that could contaminate it. Keep appropriate temperature, cleaning, supplier, and preparation records where required.",
        "Provide accurate descriptions and disclose known allergens and relevant dietary information. Do not claim that a product is allergen-free, suitable for a medical diet, or prepared under a particular standard unless you can substantiate that claim and safely meet it.",
      ],
    },
    {
      heading: "3. Packaging and handover",
      paragraphs: [
        "Package orders in clean, food-safe containers that protect the food from contamination, leakage, and damage during the selected delivery or collection process. Separate items when needed to prevent cross-contamination, and provide safe handling or storage instructions where appropriate.",
        "Only hand over an order when it is safe to do so. If food may have become unsafe, do not dispatch or serve it. Notify the customer and use the platform's cancellation or refund process instead.",
      ],
    },
    {
      heading: "4. Complaints and safety incidents",
      paragraphs: [
        "Take every report of suspected food poisoning, allergic reaction, contamination, foreign objects, poor hygiene, or unsafe food seriously. Stop selling the affected item immediately, preserve relevant preparation and supplier records, and notify Fetcha through the vendor Support inbox as soon as possible. Cooperate with reasonable requests for information and with any authority investigation.",
        "Do not discourage a customer from seeking medical care or reporting a concern to the appropriate authority. Where a product or ingredient may affect other customers, promptly identify affected orders and take reasonable steps to notify them and prevent further supply.",
      ],
    },
    {
      heading: "5. Review and platform action",
      paragraphs: [
        "Fetcha may review order records and request information to assess a food-safety or hygiene complaint. Depending on the seriousness, evidence, and applicable law, Fetcha may pause an item or shop, stop new orders, require corrective action, restrict payouts where legally and contractually permitted, suspend an account, or remove a vendor from the platform.",
        "A serious incident or repeated substantiated complaints may lead to immediate suspension or de-listing while the matter is investigated. Fetcha will consider the information available and, where appropriate, explain the decision and how to contact support or request a review. Platform action does not replace your duty to protect customers, meet legal reporting requirements, or cooperate with authorities.",
      ],
    },
    {
      heading: "6. Continuing obligation",
      paragraphs: [
        "These standards apply to every item, order, staff member, and fulfilment method associated with your vendor account. Keep your procedures current, train relevant staff, and tell Fetcha promptly if you can no longer meet these requirements.",
      ],
    },
  ],
};
