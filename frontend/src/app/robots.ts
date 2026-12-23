import type { MetadataRoute } from "next";

/** Sistema fechado de clientes: nada aqui deve ser indexado ou varrido. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", disallow: "/" }],
  };
}
