"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CITIES, type City } from "@/core/geo";
import type { Profile } from "@/core/guardrails";
import { api } from "./api";
import { useSubmit } from "./use-submit";

const DIETS = [["veg", "Vegetarian"], ["jain", "Jain"], ["eggetarian", "Eggetarian"], ["nonveg", "Non-vegetarian"]] as const;
const ALLERGENS = [
  ["peanut", "Peanuts"], ["tree_nut", "Tree nuts"], ["dairy", "Dairy"], ["gluten", "Gluten"],
  ["egg", "Egg"], ["soy", "Soy"], ["shellfish", "Shellfish"],
] as const;

function savedArea(profile: Profile) {
  const areas = Object.entries(CITIES[profile.city as City]);
  return areas.find(([, p]) => p.lat === profile.lat && p.lng === profile.lng)?.[0];
}

/** Sign-up without a profile, profile editing with one. */
export function AccountForm({ profile }: { profile?: Profile }) {
  const router = useRouter();
  const [city, setCity] = useState<City>((profile?.city as City) ?? "Bengaluru");
  const [saved, setSaved] = useState(false);
  const known = new Set<string>(ALLERGENS.map(([id]) => id));

  const { onSubmit, pending, error } = useSubmit(async (form) => {
    setSaved(false);
    const text = (name: string) => String(form.get(name) ?? "");
    const details = {
      diet: text("diet"), city: text("city"), area: text("area"), address: text("address"),
      allergens: [...form.getAll("allergens"), ...text("other").split(",").filter((a) => a.trim())],
      budget: text("budget") ? Number(text("budget")) : null,
    };
    if (profile) {
      await api("/api/profile", "PUT", details);
      setSaved(true);
    } else {
      await api("/api/auth/signup", "POST", { ...details, name: text("name"), email: text("email"), password: text("password") });
      router.push("/");
      router.refresh();
    }
  });

  return (
    <form onSubmit={onSubmit} className="card mx-auto max-w-lg space-y-5">
      <h1 className="text-2xl font-semibold">{profile ? "Your profile" : "Create your account"}</h1>
      {!profile && (
        <>
          <label className="block space-y-1"><span>Name</span><input className="field" name="name" autoComplete="name" required /></label>
          <label className="block space-y-1"><span>Email</span><input className="field" name="email" type="email" autoComplete="email" required /></label>
          <label className="block space-y-1"><span>Password, at least 8 characters</span>
            <input className="field" name="password" type="password" minLength={8} autoComplete="new-password" required /></label>
        </>
      )}
      <label className="block space-y-1"><span>Diet</span>
        <select className="field" name="diet" defaultValue={profile?.diet ?? "veg"}>
          {DIETS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
      <fieldset className="space-y-2">
        <legend>Allergies. Genie can never add a dish that contains these.</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {ALLERGENS.map(([id, label]) => (
            <label key={id} className="flex items-center gap-2">
              <input type="checkbox" name="allergens" value={id} defaultChecked={profile?.allergens.includes(id)} className="accent-brand" />{label}
            </label>
          ))}
        </div>
        <input className="field" name="other" aria-label="Other allergies" placeholder="Others, separated by commas"
          defaultValue={profile?.allergens.filter((a) => !known.has(a)).join(", ")} />
      </fieldset>
      <label className="block space-y-1"><span>Usual budget per order in rupees (optional)</span>
        <input className="field" name="budget" type="number" min={50} max={100000} defaultValue={profile?.budget ?? ""} /></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1"><span>City</span>
          <select className="field" name="city" value={city} onChange={(e) => setCity(e.target.value as City)}>
            {Object.keys(CITIES).map((c) => <option key={c}>{c}</option>)}
          </select></label>
        <label className="block space-y-1"><span>Nearest area</span>
          <select key={city} className="field" name="area" defaultValue={profile?.city === city ? savedArea(profile) : undefined}>
            {Object.keys(CITIES[city]).map((a) => <option key={a}>{a}</option>)}
          </select></label>
      </div>
      <label className="block space-y-1"><span>Address</span>
        <input className="field" name="address" autoComplete="street-address" minLength={5} required defaultValue={profile?.address} /></label>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {saved && <p role="status" className="text-green-800">Profile saved.</p>}
      <button className="btn w-full" disabled={pending}>{pending ? "Saving" : profile ? "Save profile" : "Create account"}</button>
    </form>
  );
}
