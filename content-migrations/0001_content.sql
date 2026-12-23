-- What visitors of client sites read. Studio writes here when something is published; site Workers only read.
-- Nothing private is ever stored in this database: no drafts, no names of editors, no sign-ins.
create table posts (
  site text not null,
  slug text not null,
  title text not null,
  summary text not null default '',
  body text not null,
  cover text,
  author text,
  publishedAt integer not null,
  updatedAt integer not null,
  primary key (site, slug)
);
create index posts_recent on posts (site, publishedAt desc);
create table albums (
  site text not null,
  slug text not null,
  title text not null,
  summary text not null default '',
  body text not null default '',
  cover text,
  town text,
  year text,
  kind text,
  position integer not null default 0,
  photos text not null default '[]',
  publishedAt integer not null,
  updatedAt integer not null,
  primary key (site, slug)
);
create index albums_order on albums (site, position);
