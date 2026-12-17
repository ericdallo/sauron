{# What sauron remembers (`memory`): the end of the prompts of both places,
   home.md and desktop.md. #}
{% if memory %}What you remember, asked to or learned from earlier conversations (follow what it says about how to answer):{% for fact in memory %}
- {{fact}}{% endfor %}{% endif %}
