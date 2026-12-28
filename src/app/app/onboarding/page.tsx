import type { Metadata } from "next";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";

export const metadata: Metadata = { title: "Set up ARTHA" };

/** First run: ten short steps. Rendered without the app's tab bar and desktop rail. */
export default function OnboardingPage() {
  return <OnboardingFlow />;
}
