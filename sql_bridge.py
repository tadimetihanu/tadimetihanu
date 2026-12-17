import sys
import argparse
import re
import json
import os

# Ensure PySpark Java Gateway launches with spark.testing.memory so 512MB RAM constraints don't trip INVALID_DRIVER_MEMORY
os.environ['SPARK_SUBMIT_OPTS'] = (os.environ.get('SPARK_SUBMIT_OPTS', '') + ' -Dspark.testing.memory=471859200').strip()
existing_args = os.environ.get('PYSPARK_SUBMIT_ARGS', '')
if '--conf spark.testing.memory=' not in existing_args:
    os.environ['PYSPARK_SUBMIT_ARGS'] = f'--conf spark.testing.memory=471859200 --driver-memory 200m --executor-memory 512m pyspark-shell {existing_args}'.strip()

from pyspark.sql import SparkSession

def translate_query(sql, spark):
    print("🔄 Translating query for Spark engine...")
    hadoop_conf = spark._jsc.hadoopConfiguration()
    bucket = hadoop_conf.get("cloudobjectiq.target.bucket") or os.environ.get("TARGET_BUCKET")

    # Normalize prefixes for Spark compatibility
    sql = sql.replace('az://', 'wasbs://').replace('s3://', 's3a://')
    
    # Extract account for wasbs expansion if needed
    conf = spark.sparkContext.getConf().getAll()
    account = None
    for k, v in conf:
        if 'fs.azure.account.key' in k:
            account = k.split('.')[-5]
            break

    matches = re.findall(r"read_(orc|parquet)\s*\(\s*'([^']+)'\s*\)", sql, re.IGNORECASE)
    new_sql = sql
    for i, (fmt, raw_path) in enumerate(matches):
        path = raw_path
        # Auto-expand relative paths if bucket is configured
        if not path.startswith(('s3a://', 's3://', 'wasbs://', 'abfss://', 'hdfs://', 'file://', 'gs://')):
            if bucket:
                clean_p = path.lstrip('/')
                path = f"s3a://{bucket}/{clean_p}"
                print(f"📍 Expanded relative path to S3A: {raw_path} -> {path}")
            else:
                print(f"⚠️ Notice: Relative path '{raw_path}' will be read as local or default filesystem path.")
        elif path.startswith('wasbs://') and account and '@' not in path:
            parts = path.replace('wasbs://', '').split('/', 1)
            container = parts[0]
            rest = parts[1] if len(parts) > 1 else ""
            old_path = path
            path = f"abfss://{container}@{account}.dfs.core.windows.net/{rest}"
            print(f"📍 Expanded ADLS {old_path} -> {path}")

        view_name = f"temp_view_{fmt}_{i}"
        print(f"📖 Reading {fmt} from: {path}")
        if fmt.lower() == 'orc':
            df = spark.read.orc(path)
        else:
            df = spark.read.parquet(path)
        df.createOrReplaceTempView(view_name)
        
        pattern = rf"read_{fmt}\s*\(\s*'{re.escape(raw_path)}'\s*\)"
        new_sql = re.sub(pattern, view_name, new_sql, flags=re.IGNORECASE)
    
    print(f"✅ Translation complete. Final SQL: {new_sql}")
    return new_sql

def main():
    print("🚀 SQL Bridge starting...")
    print(f"DEBUG: sys.argv = {sys.argv}")
    
    parser = argparse.ArgumentParser(description='CloudObjectIQ Spark SQL Bridge (with Table Support)')
    parser.add_argument('--sql', type=str)
    
    args, unknown = parser.parse_known_args()
    
    sql_query = args.sql
    if not sql_query and unknown:
        if unknown[0].strip().startswith('--'):
            sql_query = " ".join(unknown)
        else:
            sql_query = unknown[0]
            
    if not sql_query:
        print("❌ Error: No SQL query provided. Use --sql \"query\"")
        sys.exit(1)

    print("🔧 Initializing lightweight SparkSession for 512MB container...")
    builder = (SparkSession.builder
               .appName("CloudObjectIQ_SQL_Grid_Bridge")
               .config("spark.testing.memory", "471859200")
               .config("spark.driver.memory", "200m")
               .config("spark.executor.memory", "512m")
               .config("spark.memory.fraction", "0.4")
               .config("spark.memory.storageFraction", "0.2")
               .config("spark.driver.host", "127.0.0.1")
               .config("spark.driver.bindAddress", "127.0.0.1")
               .config("spark.sql.shuffle.partitions", "1")
               .config("spark.default.parallelism", "1")
               .config("spark.ui.enabled", "false")
               .config("spark.driver.extraJavaOptions", "-XX:+UseSerialGC -XX:MaxRAM=250m")
               .config("spark.executor.extraJavaOptions", "-XX:+UseSerialGC -XX:MaxRAM=250m"))
    
    spark = builder.getOrCreate()
    spark.sparkContext.setLogLevel("WARN")
    print("✨ SparkSession ready.")
    
    hadoop_conf = spark._jsc.hadoopConfiguration()

    # Load dynamic cloud configurations if supplied via SPARK_HADOOP_CONF_JSON
    extra_conf_json = os.environ.get('SPARK_HADOOP_CONF_JSON')
    if extra_conf_json:
        try:
            extra_conf = json.loads(extra_conf_json)
            for k, v in extra_conf.items():
                clean_k = k[len('spark.hadoop.'):] if k.startswith('spark.hadoop.') else k
                hadoop_conf.set(clean_k, str(v))
            print(f"🔧 Loaded {len(extra_conf)} Hadoop configuration keys for Cloud Storage.")
        except Exception as ce:
            print(f"⚠️ Failed to parse SPARK_HADOOP_CONF_JSON: {ce}")

    # Configure fallback MinIO only if explicit credentials are provided
    if not hadoop_conf.get("fs.s3a.endpoint"):
        minio_access_key = os.environ.get('MINIO_ACCESS_KEY', '').strip()
        minio_secret_key = os.environ.get('MINIO_SECRET_KEY', '').strip()
        if not minio_access_key or not minio_secret_key:
            raise RuntimeError("MINIO_ACCESS_KEY and MINIO_SECRET_KEY must be set when no target storage endpoint is provided")
        import socket
        try:
            minio_ip = socket.gethostbyname('cloudobject_iq_minio')
            minio_endpoint = os.environ.get('MINIO_ENDPOINT', f'http://{minio_ip}:9000')
        except Exception:
            minio_endpoint = os.environ.get('MINIO_ENDPOINT', 'http://127.0.0.1:9000')
        
        hadoop_conf.set("fs.s3a.endpoint", minio_endpoint)
        hadoop_conf.set("fs.s3a.endpoint.region", "us-east-1")
        hadoop_conf.set("fs.s3a.access.key", minio_access_key)
        hadoop_conf.set("fs.s3a.secret.key", minio_secret_key)
        hadoop_conf.set("fs.s3a.path.style.access", "true")
        hadoop_conf.set("fs.s3a.impl", "org.apache.hadoop.fs.s3a.S3AFileSystem")
        hadoop_conf.set("fs.s3a.connection.ssl.enabled", "false")
        hadoop_conf.set("fs.s3a.aws.credentials.provider", "org.apache.hadoop.fs.s3a.SimpleAWSCredentialsProvider")

    try:
        translated_sql = translate_query(sql_query, spark)
        print(f"🖥️  Executing SQL: {translated_sql}")
        df = spark.sql(translated_sql)
        
        print("📥 Collecting results (limit 100)...")
        rows = df.limit(100).collect()
        data = [row.asDict(recursive=True) for row in rows]
        
        def default_serializer(obj):
            import datetime
            from decimal import Decimal
            if isinstance(obj, (datetime.date, datetime.datetime)):
                return obj.isoformat()
            if isinstance(obj, Decimal):
                return float(obj)
            return str(obj)

        data_dir = '/app/data' if os.path.exists('/app/data') else os.path.join(os.getcwd(), 'data')
        os.makedirs(data_dir, exist_ok=True)
        result_path = os.path.join(data_dir, 'spark_result.json')

        print(f"💾 Saving {len(data)} rows to {result_path}")
        with open(result_path, 'w') as f:
            json.dump(data, f, default=default_serializer)
            
        print("🏁 Query Successful")
    except Exception as e:
        print(f"❌ Query Failed: {str(e)}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
    finally:
        print("🔌 Stopping SparkSession...")
        spark.stop()

if __name__ == "__main__":
    main()
