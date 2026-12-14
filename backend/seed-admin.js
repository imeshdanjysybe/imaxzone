require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const prisma = new PrismaClient();

async function main() {
  const email = "admin@imaxzone.com";
  const password = "ImaxOFC001adminS99";

  const existing = await prisma.admin.findUnique({ where: { email } });

  if (existing) {
    const passwordHash = await bcrypt.hash(password, 10);
    await prisma.admin.update({
      where: { email },
      data: { passwordHash }
    });
    console.log("Admin password updated: " + email);
    return;
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const admin = await prisma.admin.create({
    data: { email, passwordHash }
  });

  console.log("Admin created:");
  console.log("   Email:    " + admin.email);
  console.log("   Password: " + password);
  console.log("   ID:       " + admin.id);
}

main()
  .catch((e) => {
    console.error("Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
