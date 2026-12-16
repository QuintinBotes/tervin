use std::io::{BufRead, Read};
fn main() {
    if std::env::var("WHOLE").is_ok() {
        let mut s = String::new();
        std::io::stdin().read_to_string(&mut s).unwrap();
        for line in s.split("\n%%\n") {
            let a = rules_engine::classify(line, "/tmp/w");
            println!("{:?}\t{:?}\t{:?}", a.level, line, a.reasons);
        }
        return;
    }
    for line in std::io::stdin().lock().lines() {
        let line = line.unwrap();
        if line.is_empty() {
            continue;
        }
        let a = rules_engine::classify(&line, "/tmp/w");
        println!("{:?}\t{}\t{:?}", a.level, line, a.reasons);
    }
}
