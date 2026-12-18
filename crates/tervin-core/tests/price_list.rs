use jiff::civil::Date;
use jiff::tz::TimeZone;

// Refresh the list within a quarter so an advertised estimate uses reasonably current rates.
const MAX_PRICE_AGE_DAYS: i64 = 90;

#[test]
fn the_price_list_is_no_more_than_ninety_days_old() {
    let prices = include_str!("../prices.toml");
    let as_of = prices
        .lines()
        .find_map(|line| line.strip_prefix("as_of = "))
        .expect("prices.toml must say when its prices were read");
    let date = Date::strptime("%Y-%m-%d", as_of).expect("as_of must be a TOML date");
    let today = jiff::Timestamp::now()
        .to_zoned_datetime(TimeZone::UTC)
        .date();
    let age = i64::from((today - date).get_days());
    assert!(
        (0..=MAX_PRICE_AGE_DAYS).contains(&age),
        "prices.toml is dated {date} ({age} days ago). Check the source and refresh the rates and as_of date."
    );
}
