import { Hero } from "@/components/sections/Hero";
import { FeaturedProperties } from "@/components/sections/FeaturedProperties";
import { BrandStory } from "@/components/sections/BrandStory";
import { Discovery } from "@/components/sections/Discovery";
import { Enquiry } from "@/components/sections/Enquiry";

export default function Home() {
  return (
    <main id="main">
      <Hero />
      <FeaturedProperties />
      <BrandStory />
      <Discovery />
      <Enquiry />
    </main>
  );
}
