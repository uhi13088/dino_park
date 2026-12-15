set -e
node check-route.cjs >../checks/route.log
sh python.sh check-route.py >>../checks/route.log
tail -1 ../checks/route.log
for test in guest-check pan-check zoom-check test motion-test profile;do
 node "$test.cjs" >"../checks/$test.log" 2>&1 || { tail -c 550 "../checks/$test.log";exit 1; }
 echo "$test"
 tail -2 "../checks/$test.log"
done
