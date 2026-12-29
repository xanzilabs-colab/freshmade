"use client";

import { useEffect, useId, useState } from "react";
import {
  DRIVER_TIP_PRESET_RAND,
  MAX_DRIVER_TIP_RAND,
  wholeRandTipCents,
  type DriverTipSelection,
} from "@/lib/driver-tips";

export function DriverTipSelector({ value, onChange, onValidityChange }: {
  value: DriverTipSelection;
  onChange: (selection: DriverTipSelection) => void;
  onValidityChange?: (valid: boolean) => void;
}) {
  const id = useId();
  const [customAmount, setCustomAmount] = useState("");
  const [customAmountValid, setCustomAmountValid] = useState(true);

  useEffect(() => {
    setCustomAmount(value.custom ? String(value.amountCents / 100) : "");
    setCustomAmountValid(true);
    onValidityChange?.(true);
  }, [onValidityChange, value.amountCents, value.custom]);

  function choosePreset(amountRand: number) {
    setCustomAmount("");
    setCustomAmountValid(true);
    onValidityChange?.(true);
    onChange({ amountCents: wholeRandTipCents(amountRand), custom: false });
  }

  function chooseCustom() {
    setCustomAmount("0");
    setCustomAmountValid(true);
    onValidityChange?.(true);
    onChange({ amountCents: 0, custom: true });
  }

  function updateCustomAmount(value: string) {
    setCustomAmount(value);
    if (!/^\d+$/.test(value)) {
      setCustomAmountValid(false);
      onValidityChange?.(false);
      return;
    }
    const amountRand = Number(value);
    if (!Number.isSafeInteger(amountRand) || amountRand > MAX_DRIVER_TIP_RAND) {
      setCustomAmountValid(false);
      onValidityChange?.(false);
      return;
    }
    setCustomAmountValid(true);
    onValidityChange?.(true);
    onChange({ amountCents: wholeRandTipCents(amountRand), custom: true });
  }

  return <section className="cm-driver-tip" aria-labelledby={`${id}-title`}>
    <div className="cm-driver-tip-heading">
      <h2 id={`${id}-title`}>Tip Your Driver</h2>
      <p>100% of your tip goes directly to your driver.</p>
    </div>
    <div className="cm-driver-tip-options" role="radiogroup" aria-label="Choose a driver tip">
      {DRIVER_TIP_PRESET_RAND.map((amountRand) => {
        const amountCents = wholeRandTipCents(amountRand);
        const selected = !value.custom && value.amountCents === amountCents;
        return <button
          type="button"
          key={amountRand}
          role="radio"
          aria-checked={selected}
          aria-label={amountRand === 0 ? "R0, no tip" : `Tip R${amountRand}`}
          className={`cm-driver-tip-pill${selected ? " is-selected" : ""}`}
          onClick={() => choosePreset(amountRand)}
        >R{amountRand}</button>;
      })}
      <button
        type="button"
        role="radio"
        aria-checked={value.custom}
        className={`cm-driver-tip-pill${value.custom ? " is-selected" : ""}`}
        onClick={chooseCustom}
      >Custom</button>
    </div>
    {value.custom && <label className="cm-driver-tip-custom" htmlFor={`${id}-custom`}>
      <span>Custom amount (whole Rand)</span>
      <span className="cm-driver-tip-input"><span>R</span><input
        id={`${id}-custom`}
        type="number"
        inputMode="numeric"
        min={0}
        max={MAX_DRIVER_TIP_RAND}
        step={1}
        required
        value={customAmount}
        onChange={(event) => updateCustomAmount(event.currentTarget.value)}
        aria-label="Custom tip amount in whole Rand"
        aria-invalid={!customAmountValid}
      /></span>
      {!customAmountValid && <span className="cm-driver-tip-error" role="alert">Enter a whole Rand amount of R0 or more.</span>}
    </label>}
  </section>;
}
