create table events (
  site text not null,
  slug text not null,
  title text not null,
  summary text not null default '',
  body text not null default '',
  cover text,
  startsOn text not null,
  endsOn text,
  time text,
  place text,
  address text,
  link text,
  linkLabel text,
  publishedAt integer not null,
  updatedAt integer not null,
  primary key (site, slug)
);
create index events_when on events (site, startsOn);
create table sponsors (
  site text not null,
  slug text not null,
  title text not null,
  logo text,
  link text,
  tier text,
  note text,
  position integer not null default 0,
  publishedAt integer not null,
  updatedAt integer not null,
  primary key (site, slug)
);
create index sponsors_order on sponsors (site, position);
