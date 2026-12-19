ALTER TABLE "User" ADD COLUMN "preferredGenreIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];

ALTER TABLE "User" ADD CONSTRAINT "User_preferredGenreIds_cardinality"
  CHECK (cardinality("preferredGenreIds") <= 3);
