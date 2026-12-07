import { blur } from "./image-placeholders";
import type { SiteImage } from "./properties";

export const storyImage: SiteImage = {
  src: "/images/story-window-light.jpg",
  alt: "A brass table lamp on a wooden desk beside open balcony doors, the sea and distant hills soft in the evening light beyond.",
  width: 2400,
  height: 1597,
  blurDataURL: blur.storyWindowLight,
  position: "object-[38%_50%] lg:object-[40%_50%]",
};
