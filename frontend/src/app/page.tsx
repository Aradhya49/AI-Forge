import { LandingHeader } from "@/components/landing/landing-header";
import { Capabilities, FinalCta, Hero, LandingFooter, Methodologies } from "@/components/landing/sections";

export default function LandingPage() {
  return (
    <>
      <LandingHeader />
      <main>
        <Hero />
        <Capabilities />
        <Methodologies />
        <FinalCta />
      </main>
      <LandingFooter />
    </>
  );
}
