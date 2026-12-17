//! Drive the production hybrid integrator with an isolated particle.
use accreto_lab::solids::Solids;
use serde_json::{Value, json};
use std::io::stdin;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let data: Value = serde_json::from_reader(stdin())?;
    let row: Vec<f64> = serde_json::from_value(data["row"].clone())?;
    let times: Vec<f64> = serde_json::from_value(data["times"].clone())?;
    let days = data["days"].as_f64().ok_or("Missing step")?;
    let mut s = Solids::new(&row, 0., 0., true, true)?;
    for time in times {
        while s.time() < time && s.gain() == 0. {
            s.advance_hybrid(time, days, 1000)?;
        }
        println!(
            "{}",
            json!({"time":time,"rows":s.rows(),"events":s.drain(),"gain":s.gain()})
        );
        if s.gain() > 0. {
            break;
        }
    }
    Ok(())
}
