export type Testimonial = {
  quote: string;
  name: string;
  role: string;
};

// Placeholder voices shown beside the sign-in sheet until the owner sends the
// final copy. Each entry should describe one thing PDFlexi actually does, so a
// first-time visitor learns what the product offers. Replace the array contents
// only; the sheet picks one entry at random each time it opens.
export const testimonials: Testimonial[] = [
  {
    quote:
      "I merged 40 scanned invoices into one file in under a minute, and the page numbers came out right.",
    name: "Hana K.",
    role: "Accounting lead",
  },
  {
    quote:
      "Compressing a 180 MB contract to 4 MB without losing the signature quality felt like magic.",
    name: "Omar S.",
    role: "Legal assistant",
  },
  {
    quote:
      "Lexi reads a 60-page report and gives me the summary I actually need before a meeting.",
    name: "Layla M.",
    role: "Project manager",
  },
  {
    quote:
      "We split one 300-page binder into a separate file for each client in a single batch.",
    name: "Yousef A.",
    role: "Operations",
  },
  {
    quote:
      "I scanned Arabic and English pages, and the searchable text came out clean in both.",
    name: "Nour H.",
    role: "Researcher",
  },
  {
    quote:
      "I filled a government form, signed it and sent it back, all from my phone.",
    name: "Rania T.",
    role: "Freelancer",
  },
  {
    quote:
      "Redacting names before sharing case files used to take hours. Now it takes a few clicks.",
    name: "Karim B.",
    role: "Paralegal",
  },
  {
    quote:
      "Turning our lecture slides into editable Word documents saved me a whole weekend.",
    name: "Sara D.",
    role: "Teacher",
  },
  {
    quote:
      "The workspace shows my team the latest version of a file instead of ten copies in chat.",
    name: "Ahmed R.",
    role: "Studio owner",
  },
  {
    quote:
      "I asked Lexi to pull every date and amount from a contract. It found all of them.",
    name: "Dina F.",
    role: "Startup founder",
  },
  {
    quote:
      "No installs and no accounts on three different sites. Everything happens in one place.",
    name: "Tariq N.",
    role: "Student",
  },
  {
    quote: "Watermarking 200 product photos with our logo took one run.",
    name: "Maya J.",
    role: "Marketing",
  },
  {
    quote:
      "Password-protecting client documents is now part of our standard workflow.",
    name: "Hassan L.",
    role: "Consultant",
  },
  {
    quote:
      "The file opened on my old phone without breaking a single line of the layout.",
    name: "Iman Z.",
    role: "Sales representative",
  },
  {
    quote:
      "I compare two versions of a proposal side by side and immediately see what changed.",
    name: "Bilal E.",
    role: "Bid manager",
  },
  {
    quote:
      "Exporting a whole folder as one bookmarked PDF made onboarding packs easy to send.",
    name: "Farah G.",
    role: "HR",
  },
  {
    quote:
      "Cropping, rotating and cleaning scans until they look like originals, with no design app.",
    name: "Sami O.",
    role: "Office administrator",
  },
  {
    quote:
      "Lexi translates a document and keeps the layout, so I can send it straight to a client abroad.",
    name: "Huda W.",
    role: "Importer",
  },
  {
    quote:
      "Removing a blank page used to break everything in other tools. Here it just works.",
    name: "Zaid P.",
    role: "Engineer",
  },
  {
    quote:
      "I signed up to sign one document, and ended up moving all my paperwork here.",
    name: "Amal C.",
    role: "Small business owner",
  },
];

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

/** One entry per sheet opening: a different voice each time. */
export function pickTestimonial(
  list: Testimonial[] = testimonials,
  random = Math.random,
): Testimonial {
  if (list.length === 0) return { quote: "", name: "", role: "" };
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
}
