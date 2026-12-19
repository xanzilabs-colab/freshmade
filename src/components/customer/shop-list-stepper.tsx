const steps = ["List", "Review", "Match", "Pay", "Track"];

export function ShopListStepper({ currentStep }: { currentStep: number }) {
  return <nav className="cm-shoplist-steps" aria-label="Shop List progress">
    {steps.map((step, index) => <span
      className={`cm-shoplist-step${index < currentStep ? " is-done" : ""}${index === currentStep ? " is-current" : ""}`}
      aria-current={index === currentStep ? "step" : undefined}
      key={step}
    >{step}</span>)}
  </nav>;
}
