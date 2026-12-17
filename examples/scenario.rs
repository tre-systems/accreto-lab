//! Resumable, native full-disk integration. Usage: cargo run --release
//! --example scenario -- DIRECTORY [target_years] [seed] [days] [--profiles]
use accreto_lab::solids::{Solids, disk_state};
use serde_json::{Value, json};
use std::{env, error::Error, fs, path::PathBuf, time::Instant};
fn main() -> Result<(), Box<dyn Error>> {
    let mut args = env::args().skip(1);
    let dir = PathBuf::from(args.next().ok_or("Output directory required")?);
    let target: u32 = args.next().unwrap_or("100000".into()).parse()?;
    let seed: u32 = args.next().unwrap_or("2005".into()).parse()?;
    let days: f64 = args.next().unwrap_or("8".into()).parse()?;
    let profiles = match args.next().as_deref() {
        None => false,
        Some("--profiles") => true,
        _ => return Err("Unknown option".into()),
    };
    if profiles {
        fs::create_dir_all(dir.join("profiles"))?;
    }
    if args.next().is_some() || !(1..=3_000_000).contains(&target) {
        return Err("Check arguments".into());
    }
    fs::create_dir_all(&dir)?;
    let file = dir.join("disk.json");
    let settings =
        json!({"seed":seed,"days":days,"drag":true,"accrete":true,"direct":true,"solver":"hybrid"});
    let mut prior = [0.; 4];
    let (mut s, mut events, mut history, offset) = if file.try_exists()? {
        let data: Value = serde_json::from_slice(&fs::read(&file)?)?;
        if data["settings"] != settings || data["format"] != "accreto-lab/native-v1" {
            return Err("Incompatible checkpoint".into());
        }
        if data.get("jumps").is_some() != profiles {
            return Err("Restart must retain the profile setting".into());
        }
        if profiles {
            prior = serde_json::from_value(data["jumps"].clone())?;
        }
        let rows: Vec<f64> = serde_json::from_value(data["rows"].clone())?;
        let epoch = data["years"].as_f64().ok_or("Missing epoch")?;
        if epoch > target as f64 {
            return Err("Target precedes checkpoint".into());
        }
        let mut s = Solids::new(
            &rows,
            epoch,
            data["star"].as_f64().ok_or("Missing sink mass")?,
            true,
            true,
        )?;
        s.restore_clock(data["carry"].as_f64().ok_or("Missing clock correction")?)?;
        (
            s,
            serde_json::from_value::<Vec<f64>>(data["events"].clone())?,
            serde_json::from_value::<Vec<Value>>(data["history"].clone())?,
            data["steps"].as_u64().ok_or("Missing step count")?,
        )
    } else {
        (
            Solids::new(&disk_state(seed), 0., 0., true, true)?,
            vec![],
            vec![],
            0,
        )
    };
    if profiles {
        s.track_transfers();
    }
    let now = Instant::now();
    loop {
        if history.is_empty() || s.time() < target as f64 {
            if !history.is_empty() {
                let end = ((s.time() as u32 / 100 + 1) * 100).min(target) as f64;
                while s.advance_hybrid(end, days, 10000)? < end {}
            }
            events.extend(s.drain());
            let rows = s.rows();
            let (mut total, mut largest, mut embryos, mut cores) = (0., 0_f64, 0., 0);
            for p in rows.as_chunks::<10>().0 {
                total += p[2];
                if (p[1] as u8).is_multiple_of(2) {
                    cores += 1;
                    embryos += p[2];
                    largest = largest.max(p[2]);
                }
            }
            if !rows.iter().all(|x| x.is_finite())
                || (total + s.gain() - 24.81).abs() > 1e-8
                || rows.len() / 10 + events.len() / 8 != 4803
            {
                return Err("Invalid state or mass ledger".into());
            }
            let years = s.time();
            let steps = offset + s.steps() as u64;
            let star = s.gain();
            let packets = rows.len() / 10 - cores;
            let fraction = embryos / total;
            history.push(json!({"years":years,"solid":total,"largest":largest,"cores":cores,"packets":packets,"fraction":fraction,"star":star,"balance":total+star-24.81}));
            let mut data = json!({"format":"accreto-lab/native-v1","settings":settings,"years":years,"carry":s.clock_error(),"steps":steps,"star":star,"rows":rows,"events":events,"history":history});
            if profiles {
                let mut jumps = s.transfer_budget();
                for (v, prefix) in jumps.iter_mut().zip(prior) {
                    *v += prefix;
                }
                data["jumps"] = json!(jumps);
                if (years as u32).is_multiple_of(1000) || years == target as f64 {
                    let point = json!({"years":years,"star":star,"rows":rows,"budget":s.orbital_budget(),"jumps":jumps});
                    let tmp = dir.join("profile.tmp");
                    fs::write(&tmp, serde_json::to_vec(&point)?)?;
                    fs::rename(tmp, dir.join("profiles").join(format!("{years:.0}.json")))?;
                }
            }
            let tmp = dir.join("disk.tmp");
            fs::write(&tmp, serde_json::to_vec(&data)?)?;
            fs::rename(tmp, &file)?;
            println!(
                "{years:.0} {steps} {total:.6} {largest:.6} {cores} {packets} {fraction:.8} {:.3}",
                now.elapsed().as_secs_f64()
            );
        }
        if s.time() >= target as f64 {
            break;
        }
    }
    Ok(())
}
